#Requires -Version 7.6
param(
    [Parameter(Mandatory)][string]$CachePath,
    [string]$Repository,
    [string]$CatalogPath,
    [string]$NativeMetadataPath
)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'McBuilder.psm1') -Force
if (-not $NativeMetadataPath) {
    Restore-McToolchain -CachePath $CachePath -Repository $Repository
}

if (-not $CatalogPath) { exit 0 }
if (-not (Test-Path -LiteralPath $CatalogPath -PathType Leaf)) { throw "Catalog manifest not found: $CatalogPath" }

$catalog = Get-Content -LiteralPath $CatalogPath -Raw | ConvertFrom-Json
$differences = @($catalog.intentionalDifferences)
$failures = [Collections.Generic.List[string]]::new()

function Test-CatalogDifference {
    param($Resource, $Property, [string]$Kind)
    [bool]($differences | Where-Object {
        $_.resource -ceq $Resource -and $_.property -ceq $Property -and $_.kind -ceq $Kind
    } | Select-Object -First 1)
}

function ConvertTo-CatalogType {
    param([string]$Type)
    $text = $Type.Trim()
    if ($text.StartsWith('[') -and $text.EndsWith(']')) {
        $text = $text.Substring(1, $text.Length - 2)
    }
    if ($text -match '^(System\.)?String$' -or $text -match 'String$' -and $text -notmatch '\[\]$') { return 'string' }
    if ($text -match 'String\[\]$|string\[\]$') { return 'string[]' }
    if ($text -match 'Bool(ean)?$|Nullable\[.*Bool') { return 'boolean' }
    if ($text -match '(U?Int16|U?Int32|U?Int64)$') { return 'integer' }
    $text
}

function Compare-CatalogProperty {
    param(
        $Schema,
        $Property,
        [string]$NativeType,
        [string[]]$NativeValues = @(),
        [bool]$Key,
        [bool]$Mandatory
    )
    $id = "$($Schema.resourceName).$($Property.name)"
    $type = ConvertTo-CatalogType $NativeType
    if ($type -ne $Property.type -and
        -not (Test-CatalogDifference $Schema.resourceName $Property.name 'type') -and
        -not (Test-CatalogDifference $Schema.resourceName $Property.name 'nullable-boolean')) {
        $failures.Add("TYPE $id catalog=$($Property.type) module=$type ($NativeType)")
    }
    if ($Key -ne [bool]$Property.isKey) {
        $failures.Add("KEY $id catalog=$($Property.isKey) module=$Key")
    }
    $nativeMandatory = $Key -or $Mandatory
    if ($nativeMandatory -ne [bool]$Property.required) {
        $failures.Add("MANDATORY $id catalog=$($Property.required) module=$nativeMandatory")
    }
    if ($Property.enumValues -and $NativeValues.Count) {
        $moduleOnly = @($NativeValues | Where-Object { $_ -cnotin $Property.enumValues })
        $catalogOnly = @($Property.enumValues | Where-Object { $_ -cnotin $NativeValues })
        $caseOnly = @($moduleOnly | Where-Object { $Property.enumValues -contains $_ }) # documented casing differences
        $hasCaseAllow = Test-CatalogDifference $Schema.resourceName $Property.name 'enum-casing'
        if ($moduleOnly.Count -or $catalogOnly.Count) {
            if (-not $hasCaseAllow -or @($NativeValues | Sort-Object) -ne @($Property.enumValues | Sort-Object)) {
                $nativeInsensitive = @($NativeValues | ForEach-Object { $_.ToLowerInvariant() } | Sort-Object)
                $catalogInsensitive = @($Property.enumValues | ForEach-Object { $_.ToLowerInvariant() } | Sort-Object)
                if (-not $hasCaseAllow -or ($nativeInsensitive -join [char]0) -cne ($catalogInsensitive -join [char]0)) {
                    $failures.Add("ENUM $id missing=$($moduleOnly -join ',') extra=$($catalogOnly -join ',')")
                }
            }
        }
        if ($caseOnly.Count -gt 0 -and -not $hasCaseAllow) {
            $failures.Add("ENUM-CASE $id catalog and module casing differ")
        }
    } elseif ($Property.enumValues -and -not $NativeValues.Count -and
        -not (Test-CatalogDifference $Schema.resourceName $Property.name 'strict-enum')) {
        $failures.Add("ENUM $id is stricter than the module schema; add and justify an intentional difference")
    }
}

if ($NativeMetadataPath) {
    if (-not (Test-Path -LiteralPath $NativeMetadataPath -PathType Leaf)) {
        throw "Native catalog metadata not found: $NativeMetadataPath"
    }
    $nativeCatalog = Get-Content -LiteralPath $NativeMetadataPath -Raw | ConvertFrom-Json
    foreach ($schema in @($catalog.schemas)) {
        $resource = @($nativeCatalog.resources | Where-Object resourceName -ceq $schema.resourceName) |
            Select-Object -First 1
        if (-not $resource) { $failures.Add("MISSING-RESOURCE $($schema.resourceName)"); continue }
        $native = @{}
        foreach ($property in $resource.properties) { $native[$property.name] = $property }
        foreach ($property in $schema.properties) {
            $actual = $native[$property.name]
            if (-not $actual) { $failures.Add("MISSING-PROPERTY $($schema.resourceName).$($property.name)"); continue }
            Compare-CatalogProperty -Schema $schema -Property $property -NativeType ([string]$actual.type) `
                -NativeValues @($actual.values) -Key ([bool]$actual.isKey) -Mandatory ([bool]$actual.isMandatory)
        }
    }
} elseif ($IsWindows) {
    $env:PSModulePath = "$CachePath$([IO.Path]::PathSeparator)$PSHOME/Modules"
    $lock = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'toolchain.lock.json') -Raw | ConvertFrom-Json
    Import-Module (Join-Path $CachePath "PSDesiredStateConfiguration/$($lock.compiler.Windows)/PSDesiredStateConfiguration.psd1") -Force
    foreach ($schema in @($catalog.schemas | Where-Object platform -eq 'Windows')) {
        $resource = @(Get-DscResource -Name $schema.resourceName -Module @{
            ModuleName = $schema.moduleName
            ModuleVersion = $schema.moduleVersion
        }) | Select-Object -First 1
        if (-not $resource) { $failures.Add("MISSING-RESOURCE $($schema.resourceName)"); continue }
        $mof = @(
            Get-ChildItem -LiteralPath (Join-Path $CachePath $schema.moduleName) -Recurse -File -Filter '*.schema.mof' |
                Get-Content -Raw
        ) -join "`n"
        $class = [regex]::Match($mof, "(?ms)class\s+$([regex]::Escape($schema.mofClassName))\s*(?::[^{]+)?\{(?<body>.*?)(?=^\s*class\s+|^\s*\};)")
        if (-not $class.Success) { $failures.Add("MISSING-SCHEMA $($schema.resourceName)"); continue }
        $qualifiers = @{}
        foreach ($match in [regex]::Matches($class.Groups['body'].Value,
            '(?m)^\s*\[(?<qualifiers>[^\]]+)\]\s+[^\r\n;]+\s+(?<name>[A-Za-z_]\w*)\s*;')) {
            $qualifiers[$match.Groups['name'].Value] = $match.Groups['qualifiers'].Value
        }
        $native = @{}
        foreach ($property in $resource.Properties) { $native[$property.Name] = $property }
        foreach ($property in $schema.properties) {
            $actual = $native[$property.name]
            if (-not $actual) { $failures.Add("MISSING-PROPERTY $($schema.resourceName).$($property.name)"); continue }
            $flags = $qualifiers[$property.name]
            Compare-CatalogProperty -Schema $schema -Property $property -NativeType ([string]$actual.PropertyType) `
                -NativeValues @($actual.Values) -Key ([bool]($flags -match '(^|,)\s*Key\b')) `
                -Mandatory ([bool]($flags -match '(^|,)\s*Required\b'))
        }
        $extra = @($native.Keys | Where-Object { $_ -cnotin @($schema.properties.name) })
        foreach ($name in $extra) { Write-Host "Informational: module property not exposed in catalog: $($schema.resourceName).$name" }
    }
} else {
    $sources = @(Get-ChildItem -LiteralPath (Join-Path $CachePath 'nxtools') -Recurse -File |
        Where-Object Extension -in @('.ps1', '.psm1'))
    $text = ($sources | Get-Content -Raw) -join "`n"
    $enumValues = @{}
    foreach ($match in [regex]::Matches($text, '(?ms)^\s*enum\s+(?<name>[A-Za-z_]\w*)\s*\{(?<body>.*?)\}')) {
        $values = @([regex]::Matches($match.Groups['body'].Value, '(?<value>[A-Za-z_]\w*)\s*(?:=|,|$)') |
            ForEach-Object { $_.Groups['value'].Value })
        $enumValues[$match.Groups['name'].Value] = $values
    }
    foreach ($schema in @($catalog.schemas | Where-Object platform -eq 'Linux')) {
        $class = [regex]::Match($text, "(?ms)^\s*class\s+$([regex]::Escape($schema.mofClassName))\s*\{(?<body>.*?)(?=^\s*(?:\[[^\r\n]+\]\s*)*class\s+|\z)")
        if (-not $class.Success) { $failures.Add("MISSING-RESOURCE $($schema.resourceName)"); continue }
        $properties = @{}
        foreach ($match in [regex]::Matches($class.Groups['body'].Value,
            '(?ms)^\s*(?<attrs>(?:\[[^\r\n]+\]\s*)*)\[(?<type>[^\r\n]+)\]\s*\$(?<name>[A-Za-z_]\w*)\b')) {
            $attributes = $match.Groups['attrs'].Value
            if ($attributes -notmatch 'DscProperty') { continue }
            $type = $match.Groups['type'].Value
            $values = @()
            $validate = [regex]::Match($attributes, 'ValidateSet\s*\((?<values>.*?)\)')
            if ($validate.Success) {
                $values = @([regex]::Matches($validate.Groups['values'].Value, "['""]([^'""]+)['""]") |
                    ForEach-Object { $_.Groups[1].Value })
            }
            if ($enumValues.ContainsKey($type)) { $values = @($enumValues[$type]); $type = 'string' }
            $properties[$match.Groups['name'].Value] = [pscustomobject]@{
                Type = $type
                Key = $attributes -match 'DscProperty\s*\([^\)]*Key'
                Mandatory = $attributes -match 'DscProperty\s*\([^\)]*Mandatory'
                Values = $values
            }
        }
        foreach ($property in $schema.properties) {
            $actual = $properties[$property.name]
            if (-not $actual) { $failures.Add("MISSING-PROPERTY $($schema.resourceName).$($property.name)"); continue }
            Compare-CatalogProperty -Schema $schema -Property $property -NativeType ([string]$actual.Type) `
                -NativeValues @($actual.Values) -Key ([bool]$actual.Key) -Mandatory ([bool]$actual.Mandatory)
        }
        $extra = @($properties.Keys | Where-Object { $_ -cnotin @($schema.properties.name) })
        foreach ($name in $extra) { Write-Host "Informational: module property not exposed in catalog: $($schema.resourceName).$name" }
    }
}

if ($failures.Count) { throw "Pinned DSC catalog conformance failed:`n$($failures -join "`n")" }
Write-Host "Pinned DSC catalog conformance passed."
