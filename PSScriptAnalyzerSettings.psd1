@{
    IncludeRules = @(
        'PSAvoidUsingInvokeExpression',
        'PSAvoidUsingPlainTextForPassword',
        'PSAvoidGlobalVars',
        'PSUseShouldProcessForStateChangingFunctions',
        'PSUseApprovedVerbs',
        'PSAvoidUsingEmptyCatchBlock',
        'PSUseDeclaredVarsMoreThanAssignments'
    )
    Rules = @{
        PSAvoidUsingInvokeExpression = @{ Enable = $true; Severity = 'Error' }
        PSAvoidUsingPlainTextForPassword = @{ Enable = $true; Severity = 'Error' }
        PSAvoidGlobalVars = @{ Enable = $true; Severity = 'Error' }
        PSUseShouldProcessForStateChangingFunctions = @{ Enable = $true; Severity = 'Error' }
        PSUseApprovedVerbs = @{ Enable = $true; Severity = 'Error' }
        PSAvoidUsingEmptyCatchBlock = @{ Enable = $true; Severity = 'Error' }
        PSUseDeclaredVarsMoreThanAssignments = @{ Enable = $true; Severity = 'Error' }
    }
}
