$ErrorActionPreference = "Stop"
$BackendDirectory = $PSScriptRoot
$VirtualPython = Join-Path $BackendDirectory ".venv\Scripts\python.exe"
if (-not (Test-Path -LiteralPath $VirtualPython)) {
    throw "Ambiente virtual nao encontrado em backend\.venv. Crie-o com: py -3.12 -m venv .venv ; .venv\Scripts\python.exe -m pip install -r requirements.txt"
}
Set-Location -LiteralPath $BackendDirectory
# Desenvolvimento local: DEBUG ligado (o padrao do projeto e desligado).
if (-not $env:DJANGO_DEBUG) { $env:DJANGO_DEBUG = "True" }
& $VirtualPython -c "import sys,sqlite3; assert sys.version_info[:2]==(3,12), 'Use Python 3.12'; print('Python', sys.version.split()[0], '| SQLite', sqlite3.sqlite_version, '- OK')"
& $VirtualPython manage.py runserver
