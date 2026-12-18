# Pinned PSScriptAnalyzer version for CI and local runs: 1.25.0
@{
    IncludeRules = @(
        'PSAvoidUsingInvokeExpression'
        'PSAvoidUsingPlainTextForPassword'
        'PSAvoidGlobalVars'
        'PSUseShouldProcessForStateChangingFunctions'
        'PSUseApprovedVerbs'
        'PSAvoidUsingEmptyCatchBlock'
        'PSUseDeclaredVarsMoreThanAssignments'
    )
    Severity = @(
        'Error'
        'Warning'
    )
}
