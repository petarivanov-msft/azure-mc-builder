$ErrorActionPreference = 'Stop'
$paths = @('scripts', 'e2e', 'deploy.ps1')
$files = @(foreach ($path in $paths) {
    if (Test-Path -LiteralPath $path -PathType Container) {
        Get-ChildItem -LiteralPath $path -Recurse -File -Include '*.ps1', '*.psm1', '*.psd1'
    } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
        Get-Item -LiteralPath $path
    }
})
$findings = @(foreach ($file in $files) {
    Invoke-ScriptAnalyzer -Path $file.FullName -Settings ./PSScriptAnalyzerSettings.psd1
})
$errors = @($findings | Where-Object Severity -eq 'Error')
if ($errors.Count) {
    $errors | Format-Table ScriptName, Line, RuleName, Message -Wrap | Out-String | Write-Error
}
Write-Host "PSScriptAnalyzer checked $($files.Count) PowerShell files; $($errors.Count) errors."
