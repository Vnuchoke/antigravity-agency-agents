# Windows PowerShell 5.1+ wrapper for sync.py.
# Prefers mise-managed Python when available, then falls back to python3 / python / py -3 (3.11+).
# Avoids param() so flags such as --list, --add, and -h pass through untouched in $args.

$ErrorActionPreference = 'Stop'

$syncPy = Join-Path $PSScriptRoot 'sync.py'
if (-not (Test-Path -LiteralPath $syncPy -PathType Leaf)) {
    [Console]::Error.WriteLine("Error: sync.py not found at $syncPy")
    exit 1
}

$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
$env:PYTHONDONTWRITEBYTECODE = '1'
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
}
catch {
    # Ignore console hosts that do not permit changing OutputEncoding.
}

function Test-PythonRunner {
    param(
        [Parameter(Mandatory = $true)]
        [string]$ExePath,
        [Parameter(Mandatory = $true)]
        [string[]]$PrefixArgs
    )

    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = & $ExePath @PrefixArgs -c "import sys; print('%d.%d' % sys.version_info[:2]); sys.exit(0 if sys.version_info >= (3, 11) else 2)" 2>&1
        $exitCode = $LASTEXITCODE
    }
    catch {
        return [PSCustomObject]@{
            Ok       = $false
            ExitCode = 1
            Output   = $_.Exception.Message
        }
    }
    finally {
        $ErrorActionPreference = $prevEap
    }

    return [PSCustomObject]@{
        Ok       = ($exitCode -eq 0)
        ExitCode = $exitCode
        Output   = (($output | ForEach-Object { "$_" }) -join [Environment]::NewLine).Trim()
    }
}

# Re-join unquoted comma-separated values that PowerShell binds as Object[] inside $args.
$forwardedArgs = [System.Collections.Generic.List[string]]::new()
foreach ($arg in $args) {
    if ($arg -is [System.Array]) {
        $forwardedArgs.Add((($arg | ForEach-Object { "$_" }) -join ','))
    }
    else {
        $forwardedArgs.Add("$arg")
    }
}

function Resolve-AppCommand {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Name
    )
    try {
        return Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    }
    catch {
        return $null
    }
}

$miseCmd = Resolve-AppCommand -Name 'mise'
if ($miseCmd) {
    foreach ($prefix in @(
        @('exec', '--', 'python3'),
        @('exec', '--', 'python'),
        @('exec', 'python', '--', 'python')
    )) {
        $check = Test-PythonRunner -ExePath $miseCmd.Source -PrefixArgs $prefix
        if ($check.Ok) {
            & $miseCmd.Source @prefix $syncPy @forwardedArgs
            exit $LASTEXITCODE
        }
    }
}

foreach ($candidate in @(
    @{ Name = 'python3'; Prefix = @() },
    @{ Name = 'python';  Prefix = @() },
    @{ Name = 'py';      Prefix = @('-3') }
)) {
    $cmd = Resolve-AppCommand -Name $candidate.Name
    if (-not $cmd) {
        continue
    }
    $check = Test-PythonRunner -ExePath $cmd.Source -PrefixArgs $candidate.Prefix
    if ($check.Ok) {
        & $cmd.Source @($candidate.Prefix) $syncPy @forwardedArgs
        exit $LASTEXITCODE
    }
}

[Console]::Error.WriteLine('Error: Python 3.11+ was not found via mise, python3, python, or py -3.')
[Console]::Error.WriteLine('Install Python 3.11+ (e.g. winget install Python.Python.3.12 or via mise) and try again.')
exit 1
