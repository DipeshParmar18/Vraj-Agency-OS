/** Opens Claude's own form with the name and address filled in. Nothing is added until the owner agrees there. */
export const claudeLink = (address: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Agency&connectorUrl=${encodeURIComponent(address)}`;

/**
 * A Windows setup file that adds this agency to the ChatGPT and Google Antigravity apps, and opens Claude's form.
 * It downloads nothing, holds no key, keeps Windows' script protection on, and copies a settings file before changing it.
 */
export function setupFile(address: string): string {
  if (!/^https:\/\/[\w.-]+\/mcp$/.test(address)) throw new Error('This address cannot be used in the setup file.');
  // Reads the settings, adds one entry, and writes them back. If they cannot be read, nothing is changed.
  const antigravity = [
    "$ErrorActionPreference='Stop'", "try { $f=$env:SETTINGS; $t=''",
    'if (Test-Path -LiteralPath $f) { $t=[IO.File]::ReadAllText($f) }', "if (-not $t.Trim()) { $t='{}' }",
    '$j=ConvertFrom-Json $t', "if (-not $j.mcpServers) { $j | Add-Member -Force mcpServers ([pscustomobject]@{}) }",
    'if ($j.mcpServers.agency) { exit 2 }', '$j.mcpServers | Add-Member agency ([pscustomobject]@{serverUrl=$env:ADDRESS})',
    "if (Test-Path -LiteralPath $f) { Copy-Item -LiteralPath $f ($f+'.before-agency') }",
    '[IO.File]::WriteAllText($f,(ConvertTo-Json $j -Depth 50))', 'exit 0 } catch { exit 1 }',
  ].join('; ');
  return `@echo off
setlocal DisableDelayedExpansion
title Connect your AI apps
set "ADDRESS=${address}"
set "CODEX=%USERPROFILE%\\.codex"
if defined CODEX_HOME set "CODEX=%CODEX_HOME%"
set "GEMINI=%USERPROFILE%\\.gemini"
set "SETTINGS=%GEMINI%\\config\\mcp_config.json"

echo.
echo  This connects your agency to the AI apps on this computer:
echo  %ADDRESS%
echo.
echo  It saves no password or key. You press Allow once for each app.
echo  Please close the ChatGPT and Antigravity apps first.
echo.
pause

echo.
echo  --- ChatGPT ---
if not exist "%CODEX%\\" goto nochatgpt
if not exist "%CODEX%\\config.toml" goto addchatgpt
findstr /l /c:"[mcp_servers.agency]" "%CODEX%\\config.toml" >nul && goto haschatgpt
findstr /r /c:"^ *mcp_servers *=" "%CODEX%\\config.toml" >nul && goto badchatgpt
copy /y "%CODEX%\\config.toml" "%CODEX%\\config.toml.before-agency" >nul || goto badchatgpt
:addchatgpt
>>"%CODEX%\\config.toml" echo.
>>"%CODEX%\\config.toml" echo [mcp_servers.agency]
>>"%CODEX%\\config.toml" echo url = "%ADDRESS%"
findstr /l /c:"[mcp_servers.agency]" "%CODEX%\\config.toml" >nul || goto badchatgpt
echo  Added. Open ChatGPT, then Settings, then MCP servers.
echo  Press Authenticate next to "agency", then Allow.
goto antigravity
:haschatgpt
echo  Already added. Nothing was changed.
goto antigravity
:nochatgpt
echo  Not found. If you have the ChatGPT app, open Codex in it once, then run this again.
goto antigravity
:badchatgpt
echo  Could not add it. Please use the steps in Integrations.

:antigravity
echo.
echo  --- Google Antigravity (runs on Gemini) ---
if exist "%GEMINI%\\config\\" goto addantigravity
if not exist "%GEMINI%\\antigravity\\" goto noantigravity
mkdir "%GEMINI%\\config"
:addantigravity
powershell -NoProfile -Command "${antigravity}"
if errorlevel 2 goto hasantigravity
if errorlevel 1 goto badantigravity
echo  Added. Open Antigravity, then Plugins, then Installed.
echo  Press Authenticate next to "agency", then Allow. Paste the code you get.
goto claude
:hasantigravity
echo  Already added. Nothing was changed.
goto claude
:noantigravity
echo  Not found. If you have Antigravity, open it once, then run this again.
goto claude
:badantigravity
echo  Could not add it. Nothing was changed. Please use the steps in Integrations.

:claude
echo.
echo  --- Claude ---
echo  A Claude page opens next, already filled in.
echo  Press Continue or Add, then Connect, then Allow.
echo.
pause
start "" "${claudeLink(address).replaceAll('%', '%%')}"
echo.
echo  Done. In a new chat in your AI app, type: Do my open agency tasks
echo.
pause
`.replaceAll('\n', '\r\n');
}
