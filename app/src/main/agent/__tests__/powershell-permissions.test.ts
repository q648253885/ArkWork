/* ============================================================
 * v0.50.0 详测 — PowerShell 命令宇宙权限分级（TC-PS-001…010）
 *
 * 对应文档：docs/versions/v0.50.0/04-system-design.md §2.2 + §三 W3
 *
 * 真值表：mac 上密闭断言 PowerShell cmdlet 的五级分级
 * （workspace-readonly / external-readonly / workspace-light-write /
 *  high-risk / reject），以及 baseCommand 小写归一（Get-Content 与
 *  get-content 同判）、posix 命令零行为变化的反向核验。
 *
 * 运行（cwd=app）：node scripts/run-tests.mjs powershell-permissions
 * ============================================================ */
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { assessCommandRisk, baseCommand, REJECT_PATTERNS } from '../permissions.js'

const WS = '/tmp/arkwork-ps-test'

describe('TC-PS 只读 cmdlet → workspace-readonly（allow）', () => {
  test('TC-PS-001 Get-Content / get-content / GET-CONTENT 小写归一同判', () => {
    for (const cmd of ['Get-Content a.txt', 'get-content a.txt', 'GET-CONTENT a.txt']) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'workspace-readonly', `${cmd} 应为只读`)
      assert.equal(r.policy, 'allow', `${cmd} 应直接放行`)
    }
  })

  test('TC-PS-002 只读 cmdlet 白名单主族', () => {
    const cases = [
      'Get-ChildItem src',
      'Get-Item a.txt',
      'Get-ItemProperty a.txt',
      'Test-Path src/main',
      'Select-String TODO src',
      'Get-Date',
      'Get-Location',
      'Get-Process',
      'Get-Service',
      'Get-Command node',
      'Get-FileHash a.zip',
      'Write-Output hi',
      'Write-Host hi',
    ]
    for (const cmd of cases) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'workspace-readonly', `${cmd} 应为只读（实得 ${r.level}）`)
      assert.equal(r.policy, 'allow')
    }
  })

  test('TC-PS-003 只读 cmdlet + 链式写操作 → 升级（不漏确认）', () => {
    const r = assessCommandRisk('Get-Content a.txt && Set-Content b.txt x', WS)
    assert.notEqual(r.level, 'workspace-readonly', '链式写必须升级，不得静默放行')
    assert.equal(r.level, 'workspace-light-write')
  })
})

describe('TC-PS 系统信息查询 → external-readonly（allow）', () => {
  test('TC-PS-004 Get-ComputerInfo / Get-Host', () => {
    for (const cmd of ['Get-ComputerInfo', 'Get-Host']) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'external-readonly', `${cmd} 应为外部只读（实得 ${r.level}）`)
      assert.equal(r.policy, 'allow')
    }
  })
})

describe('TC-PS 轻写 cmdlet → workspace-light-write（light-confirm）', () => {
  test('TC-PS-005 Set-Content / Add-Content / New-Item / Copy-Item / Move-Item / Out-File', () => {
    const cases = [
      'Set-Content docs/a.md hello',
      'Add-Content log.txt line',
      'New-Item -ItemType Directory docs/new',
      'Copy-Item a.txt b.txt',
      'Move-Item a.txt b.txt',
      'Get-Content in.txt | Out-File out.txt',
      'Set-Location docs',
    ]
    for (const cmd of cases) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'workspace-light-write', `${cmd} 应为轻写（实得 ${r.level}）`)
      assert.equal(r.policy, 'light-confirm')
    }
  })

  test('TC-PS-006 轻写 cmdlet 越界 → high-risk（路径分析兜底两端同权）', () => {
    const r = assessCommandRisk('Set-Content /etc/hosts x', WS)
    assert.equal(r.level, 'high-risk', '越界轻写必须升 high-risk')
    assert.equal(r.policy, 'confirm')
  })
})

describe('TC-PS 高风险 cmdlet → high-risk（confirm）', () => {
  test('TC-PS-007 Remove-Item / Clear-Content / Set-ItemProperty / Start-Process / IEX', () => {
    const cases = [
      'Remove-Item a.txt',
      'remove-item src',
      'Clear-Content a.txt',
      'Set-ItemProperty a.txt -Name Length -Value 1',
      'Start-Process notepad',
      'Stop-Process -Name foo',
      'Invoke-Expression "rm x"',
      'iex "evil"',
    ]
    for (const cmd of cases) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'high-risk', `${cmd} 应为高风险（实得 ${r.level}）`)
      assert.equal(r.policy, 'confirm')
    }
  })

  test('TC-PS-008 Invoke-WebRequest -OutFile 网络写 → high-risk；纯 GET 不在列', () => {
    const r1 = assessCommandRisk('Invoke-WebRequest https://x -OutFile a.bin', WS)
    assert.equal(r1.level, 'high-risk', '-OutFile 落盘 = 网络写')
    const r2 = assessCommandRisk('iwr https://x -outfile a.bin', WS)
    assert.equal(r2.level, 'high-risk')
    const r3 = assessCommandRisk('Invoke-RestMethod https://api.example.com', WS)
    assert.notEqual(r3.level, 'high-risk', '纯 API 调用不落盘，不判网络写（走兜底确认）')
  })
})

describe('TC-PS 拒绝黑名单 → reject', () => {
  test('TC-PS-009 Format-Volume / Clear-Disk / Initialize-Disk / Remove-Item 递归打盘根', () => {
    const cases = [
      'Format-Volume -DriveLetter C',
      'Clear-Disk -Number 0',
      'Initialize-Disk 0',
      'Remove-Item -Recurse -Force C:\\',
    ]
    for (const cmd of cases) {
      const r = assessCommandRisk(cmd, WS)
      assert.equal(r.level, 'reject', `${cmd} 必须拒绝（实得 ${r.level}）`)
    }
    // REJECT_PATTERNS 单一事实源：新模式必须在黑名单数组内
    const joined = REJECT_PATTERNS.map((re) => re.source).join('|')
    assert.match(joined, /format-volume/, '黑名单应含 format-volume')
    assert.match(joined, /clear-disk/, '黑名单应含 clear-disk')
  })

  test('TC-PS-010 posix 零行为反向核验：原分级逐字节不变', () => {
    // 小写归一不得改变 posix 命令的既有分级
    const cases: Array<[string, string]> = [
      ['ls -la', 'workspace-readonly'],
      ['cat a.txt', 'workspace-readonly'],
      ['mkdir src', 'workspace-light-write'],
      ['npm run build', 'workspace-light-write'],
      ['rm -rf src', 'high-risk'],
      ['git status', 'workspace-readonly'],
    ]
    for (const [cmd, level] of cases) {
      assert.equal(assessCommandRisk(cmd, WS).level, level, `${cmd} 分级必须保持 ${level}`)
    }
  })
})

describe('baseCommand 小写归一', () => {
  test('路径前缀剥离（含 win32 反斜杠形态）+ 归一键只影响匹配不影响展示', () => {
    assert.equal(baseCommand('C:\\Windows\\System32\\del.exe x'), 'del.exe')
    assert.equal(baseCommand('Get-Content a.txt'), 'Get-Content')
    // 归一键：WORKSPACE_READONLY_COMMANDS 是小写集合，has(baseKey) 命中
    const r = assessCommandRisk('Get-Content a.txt', WS)
    assert.equal(r.base, 'Get-Content', '展示用 base 保持原形态')
    assert.equal(r.level, 'workspace-readonly', '匹配键归一命中白名单')
  })
})
