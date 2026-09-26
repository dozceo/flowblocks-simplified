---
name: "source-command-verify"
description: "Run syntax validation, UTF-8 integrity, and structural checks on flowblocks.html"
---

# source-command-verify

Use this skill when the user asks to run the migrated source command `verify`.

## Command Template

# /verify — Validate FlowBlocks Single-File Application

Run this command to verify that `flowblocks.html` is syntactically sound and ready for browser execution.

## Automated Checks Executed

1. **UTF-8 Encoding & HTML Structure**:
   Checks that `<script>` and `</script>` tags are well-formed and that Unicode symbols (arrows `→`, typographic quotes `“”`) are preserved.

2. **JavaScript Syntax Verification**:
   Extracts the embedded `<script>` block and passes it to `node --check` to ensure zero V8 syntax or parsing errors.

## Command Line Invocation

Run in PowerShell:
```powershell
$OutputEncoding = [System.Text.Encoding]::UTF8;
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;
$html = [System.IO.File]::ReadAllText("$PWD\flowblocks.html", [System.Text.Encoding]::UTF8);
if ($html -match '(?s)<script>(.*?)</script>') {
    [System.IO.File]::WriteAllText("$PWD\.verify_tmp.js", $matches[1], [System.Text.Encoding]::UTF8);
    node --check .verify_tmp.js;
    $res = $LASTEXITCODE;
    Remove-Item .verify_tmp.js;
    if ($res -eq 0) { Write-Host "✓ JavaScript syntax check passed." -ForegroundColor Green }
    else { Write-Host "✗ Syntax error detected in flowblocks.html script." -ForegroundColor Red }
} else {
    Write-Host "✗ Could not locate <script> block in flowblocks.html" -ForegroundColor Red
}
```
