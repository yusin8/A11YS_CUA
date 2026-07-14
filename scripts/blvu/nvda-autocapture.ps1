# 주장 B — 실제 NVDA 발화 자동 캡처 (관리자 불필요, 포터블 NVDA + Speech Logger)
# 발화 주체는 100% 실제 NVDA. 키 입력까지 자동화 → 사람 손 없이 로그 수집.
# 전제: 로그인된 인터랙티브 데스크톱 세션(NVDA는 헤드리스 불가). 실행 정책 우회 불필요 —
#       그냥 이 파일 내용을 PowerShell에 붙여 실행하거나: & ([scriptblock]::Create((Get-Content -Raw 이파일))) -Variant fixed -Tabs 5
# 사용: -Variant fixed -Tabs 5  (broken은 -Tabs 3). Tabs = 그 변형의 Tab 도달 컨트롤 수.
param(
  [string]$Variant = "fixed",
  [int]$Tabs = 5
)
$ErrorActionPreference = "Continue"
$nvda = "C:\Users\82108\nvda-portable\nvda.exe"
$iniPath = "C:\Users\82108\nvda-portable\userConfig\nvda.ini"
$logDir = "C:\Users\82108\A11YS_CUA\.omx\state\nvda-poc"
$rawLog = Join-Path $logDir "nvda-$Variant.log"
$cleanLog = Join-Path $logDir "nvda-$Variant.clean.log"
$chromeExe = (Join-Path ${env:ProgramFiles} 'Google\Chrome\Application\chrome.exe')
$profileDir = Join-Path $env:TEMP ("nvda-poc-" + (Get-Random))
$fixture = "file:///C:/Users/82108/A11YS_CUA/benchmarks/blvu-tasks/shop.html?variant=$Variant"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

# 1) NVDA 설정: 유효 config(NVDA가 생성한 schemaVersion 유지)에 병합.
#    - Speech Logger: 이 변형용 로그 파일, 2칸 구분자, 시작 시 자동 로깅
#    - 노이즈 억제: 페이지 로드 자동낭독/헤딩/랜드마크 낭독 끔 → Tab 포커스 낭독만 남음
#    ※ nvda.ini는 NVDA를 한 번 실행하면 생성됨. 없으면 먼저 nvda.exe 한 번 실행 후 종료할 것.
$raw = Get-Content $iniPath -Raw -Encoding UTF8
$raw = $raw -replace 'showWelcomeDialogAtStartup = True','showWelcomeDialogAtStartup = False'
foreach ($sec in @('speechLogger','virtualBuffers','documentFormatting')) {
  $raw = $raw -replace ("(?s)\r?\n\[" + $sec + "\].*?(?=(\r?\n\[[^\]]+\]|\Z))"), ""
}
$add = "[speechLogger]`r`n`tfolder = $logDir`r`n`tlocal = nvda-$Variant.log`r`n`tseparator = 2spc`r`n`tlogAtStartup = 1`r`n" +
       "[virtualBuffers]`r`n`tautoSayAllOnLoad = False`r`n" +
       "[documentFormatting]`r`n`treportHeadings = False`r`n`treportLandmarks = False`r`n`treportArticles = False`r`n"
$raw = $raw.TrimEnd() + "`r`n" + $add
Set-Content -Path $iniPath -Value $raw -Encoding UTF8
Set-Content -Path $rawLog -Value "" -Encoding UTF8
Write-Output "[1] config 병합 (local=nvda-$Variant.log, 노이즈 억제)"

# 2) NVDA 조용히 실행
& $nvda -q 2>$null; Start-Sleep -Seconds 2
Start-Process -FilePath $nvda -ArgumentList "-m"; Start-Sleep -Seconds 15
$preChrome = (Get-Content $rawLog -Encoding UTF8 | Measure-Object).Count
Write-Output "[2] NVDA 실행·자동로깅 시작"

# 3) 전용 프로필 Chrome로 fixture 열기(탭 복원 없음) → 제목 '미니샵' 창 활성화
$cp = Start-Process -FilePath $chromeExe -PassThru -ArgumentList `
  "--user-data-dir=$profileDir","--no-first-run","--no-default-browser-check",`
  "--hide-crash-restore-bubble","--new-window","--force-renderer-accessibility",$fixture
Start-Sleep -Seconds 10
$win = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*미니샵*' } | Select-Object -First 1
$actId = if ($win) { $win.Id } else { $cp.Id }
$ws = New-Object -ComObject WScript.Shell
1..4 | ForEach-Object { $null=$ws.AppActivate($actId); Start-Sleep -Milliseconds 500 }
Write-Output "[3] Chrome 활성화 (pid=$actId)"

# 4) Shift+Tab으로 첫 컨트롤 앞에 정렬 후, 컨트롤 수만큼 Tab
$null=$ws.SendKeys("+{TAB}"); Start-Sleep -Milliseconds 1100
for ($t=0;$t -lt $Tabs;$t++){ $null=$ws.SendKeys("{TAB}"); Start-Sleep -Milliseconds 1100 }
Start-Sleep -Seconds 1
Write-Output "[4] Tab x$Tabs 전송 완료"

# 5) 종료 + Chrome 로드 이후만 슬라이스 저장(VS Code/Slack 등 사전 노이즈 제외)
& $nvda -q 2>$null; Start-Sleep -Seconds 2
try { Stop-Process -Id $cp.Id -Force -ErrorAction SilentlyContinue } catch {}
$all = Get-Content $rawLog -Encoding UTF8
$slice = if ($all.Count -gt $preChrome) { $all[$preChrome..($all.Count-1)] } else { @() }
Set-Content -Path $cleanLog -Value $slice -Encoding UTF8
Write-Output ("[5] 발화 " + $slice.Count + "줄 → $cleanLog")
Write-Output "→ 대조: python scripts/blvu/nvda_compare.py --ours docs/results/nvda-our-utterances-$Variant.json --nvda $cleanLog"
