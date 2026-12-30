---
name: omo-check
description: OMO 통합점검. 프체크, 올체크, PR 상태, 리빌드, 업그레이드 확인, 커스텀 패치 관리, 내 PR 어떻게 됐어, 업데이트 패치 과정 같은 말에 발동. 현재 레인의 버전과 활성 커스텀 목록을 대조하고 R19 메모리 원복·작은 사용자 확장·설정의 보존과 재이식 또는 제거를 빠짐없이 챙긴다. 점검은 읽기 전용이고 설치는 승인된 범위에서만 수행한다.
version: 0.2.0
---

# omo-check — OMO 통합점검 (PR·업그레이드·커스텀·업데이트패치)

사용자가 "프체크"(별칭 유지), "올체크", "PR 어떻게 됐어", "리빌드할 거 있어?", "업그레이드 확인해줘", "내 패치 깨졌어?", "업데이트 패치 과정 봐줘" 같은 말을 하면 이 스킬이 발동한다. 읽기 전용이 기본이다.

## 현재 레인과 활성 커스텀부터 확인

모든 점검과 업데이트 요청에서 먼저 `node <USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/check-patches.mjs --strict --json`을 실행해 출력을 증거로 저장하고,
유일한 관리 원장 `<USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/PATCHES.md`와 행별 규칙 `<USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/UPDATE-RULES.ko.md`를 읽는다
(연결 안내: `references/stable-500-custom-patches.md`). exit 1이면 업데이트를 진행하지 않고,
exit 3이면 미검증 줄마다 처리 결과를 남긴다. 이 검사는 새 프로세스의 로드·동작을 보증하지 않는다.
소유자가 R19나 개별 패치 이름을 다시 말해야 하는 절차로 만들지 않는다.
현재 실행 파일·홈·확장 연결을 실측하고, 목록의 각 항목을 유지 / 새 버전용 재이식 /
공식 수정 확인 후 제거 / 미적용 이력으로 분류한다.

- stable-500이면 실제 버전 기준은 `<USER_HOME>/.bun/install/global/node_modules`와
  `<USER_HOME>/.omo-stable-500/omo.cmd`다. 예전 npm 레인의 네 슬롯이나 아래 커스텀
  네 종만으로 목록을 닫지 않는다.
- `pr-watch.mjs --upgrade`의 PR·레지스트리 결과는 보조 자료다. 그 스크립트가 원장의
  커스텀까지 검사했다고 간주하지 말고, 위 strict 검사를 함께 수행한다.
- 설치 준비·실행은 `omo-harness-beta-upgrade`의 현재 레인 절차와 연결한다
  (2026-10-21 확인: 이 이름의 설치된 스킬을 찾지 못함. 찾기 전까지는 원장의 Update-time procedure를 따른다).
  이미 승인된 업데이트 안의 필요한 보존·재이식 판단을 패치마다 다시 소유자에게 넘기지 않는다.
  원본 번들 직접 편집, 과거 파일 무조건 복원, 자동 설치·예약 감시는 추가하지 않는다.
- 다음 절차의 네 종·PR 여섯 건은 예전 점검 범위다. 현재 활성 여부와 PR 상태는 새로 확인하며,
  stable-500에서는 새 목록과 실제 레인 판정이 우선한다. 이 스킬 편집은 공개 PR 상태를 갱신한 것이 아니다.

## 기존 점검 절차

일반 호출도 항상 최신 beta를 조회한다. 1·2는 아래 명령 한 번으로 함께 수행하고, 새 beta가 있으면 준비 상태까지 자동 보고한다. 1·2·5는 증거 스냅샷 저장 외 읽기 전용이며, 3(백업)·4(설치)는 각각 명시적 승인 후에만 실행한다:

1. 보기(점검): `--upgrade`를 포함한 스크립트 실행 → PR 6건·버전·커스텀 상태 보고.
2. 새판 확인: 같은 실행에서 registry beta vs 로컬 밀림, 커스텀 4종 충돌 위험,
   `*-upgrade/pre/manifest.json` 전체 탐색으로 해당 beta용 백업 준비 여부까지 보고. 엔진 프리셋(`prompt-preset/` .js 목록) 변경분도 함께 보고 — 본품 모델별 튜닝이 바뀌면 우리 덧씌움과 겹칠 수 있어서 별도 판정. 설치·수정 실행 없음.
3. 짐싸기(백업): 올리기 전 커스텀 4종(조율파일·집규칙·모델목록·지휘문구백업)을
   `.omo/evidence/beta<NN>-upgrade/pre/`에 복사. 더해 금번 추가분(loose 모델튜닝+테스트·후크 패키지·리포트 CLI)도 같은 폴더에 복사. 별도 승인 없이 하지 않음.
4. 올리기(승인 후 실행): 사용자가 "올려"라고 하면 overlay 방식으로 업그레이드.
   npm 잠금(EBUSY) 시 즉시 중단하고 보고. 잠긴 파일은 건너뜀.
5. 물건확인(검증): 버전·도움말 동작 + 커스텀 4종 바이트 동일 + 지휘문구 존재 확인 후 보고. 더해 기능 3종 초록 확인(튜닝 suite·후크 픽스처·리포트 CLI --help 수준 실행)과 메인 모델 네이티브 프리셋 겹침 1회 프로브 — 겹치면 덧씌움 유지/조정 판정으로 보고.

1. 스크립트 실행 (프로젝트 고정 경로):
   - 항상: `node "<USER_HOME>/orca/projects/기타 작업/.omo/scripts/pr-watch.mjs" --upgrade`
   - 기본 점검과 레지스트리 beta 조회·커스텀 충돌 위험·pre 백업 점검을 한 번에 수행한다. 옵션 없는 기본 실행은 레지스트리를 조회하지 않으므로, 그 출력의 새 beta 표시를 실행 조건으로 삼거나 중복 실행하지 않는다.
   - exit 0 확인. 스냅샷은 `.omo/evidence/pr-watch/<stamp>.json`에 자동 저장.
2. 출력 diff 보고:
   - 새 beta로 밀림이 확인되면 변경 유무와 무관하게 해당 beta·커스텀 충돌 위험·백업 준비 여부를 보고한다. 조회 실패는 확인 불가로 보고하며 최신으로 단정하지 않는다.
   - 위 보고 사항과 바뀐 게 모두 없으면 "바뀐 거 없음" 한 줄로 끝.
   - 있으면 항목별 한 줄씩: PR(상태/머지가능/리뷰/코멘트 변동), ENV 버전 변동, CUSTOM 깨짐(sha 변경·directive 소멸·floor 변동).
3. 리빌드 판정 (스크립트 출력 + 아래 규칙):
   - OPEN+CONFLICTING → 다시밀기 대상 (rebase 후 푸시, 별도 승인 필요). 현재 수리 대상 4건: senpi #899 #913 #927, oh-my-openagent #6740.
   - OPEN+MERGEABLE draft → 유지 (현재 senpi #912 hold).
   - OPEN 관찰 → 손대지 않음 (남의 PR #7268, 지켜보기만).
   - 종결 7건은 폴링 제외, 역사 기록으로만 유지: CLOSED #6533 #6848 #6850 #6973 #7231, MERGED #7082 #7102 (대체 관계 #6850→#7082, #6973→#7102, #6848/#7231→#7268).
4. 절대 자동 수행 금지: 공개 PR 조작(comment/close/rebase/merge/push), 백업 없는 전역 업그레이드 실행. 필요하면 별도 승인 요청.

## 커스텀 추가점검 — GLM-5.3 max (2026-09-24 추가)

올라마 GLM-5.3·5.3-flash의 추론단계 max가 pi 엔진 기본 맵(OLLAMA_THINKING_LEVEL_MAP max→high)에서 접히는 것을 models.json 오버라이드로 우회한 커스텀 수정. models.json은 커스텀 4종(모델목록) 바이트 보존 점검에 포함되지만, 아래 3건은 별도 확인한다(모두 읽기 전용·수정 금지):

1. 행 생존: `~/.omo/agent/models.json` `providers.ollama.modelOverrides`에 `glm-5.3`·`glm-5.3-flash` 행(7키 맵, max:"max") 존재. 사라졌으면 백업 `models.json.bak-before-glm53-max-20260924` 대조해 보고. — **기본 점검(1·2)에서도 매번 확인.**
2. 미러 일관성: `powershell -NoProfile -ExecutionPolicy Bypass -File "<USER_HOME>/Desktop/OpenCode_Modes/OMO_Native_ReasoningLevels.Tests.ps1"` → FailedCount 0(53/53). 실패 시 psm1 미러 드리프트 의심 보고. — **5단계(물건확인) 때 실행.**
3. 엔진 드리프트: pi-ai(`.../node_modules/@code-yeongyu/senpi/node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js`)의 `OLLAMA_THINKING_LEVEL_MAP`·`getSupportedThinkingLevels` 계열이 기존과 달라졌으면 "미러 재실측 필요"로 보고(재실측 수정은 별도 승인). — **5단계(물건확인) 때 실행.** 원본 pi(earendil-works/pi) HEAD에서는 이 맵이 이미 제거돼 있으므로, 연규 포크가 원본을 재동기화하는 업데이트에서는 이 점검이 거의 항상 발동할 것.

근거·복구(백업 3종 경로 포함): memory `notes/facts/2026-09-24-ollama-glm53-max-reasoning-diagnosis.md`의 "업그레이드 대응 체크리스트" 절.

## 설정 회귀 가드 (2026-11-04 추가)

업데이트·재설치·설정 편집 뒤에는 아래 한 명령을 돌려 세 항목이 모두 PASS인지 확인한다. 하나라도 FAIL이면 그 상태로 작업을 시작하지 않고 먼저 복구한다.

```bash
node "<USER_HOME>/.omo-stable-500/home/.dori/check-config-guards.mjs"
```

- `promptPreset` — `~/.omo/agent/settings.json`의 `promptPreset`이 `"auto"`여야 모델별 최적화 시스템 프롬프트가 적용된다. 키가 없으면 해석 자체를 건너뛰어 **모든 세션이 일반 프롬프트로 조용히 돌아간다**(헤더에 `Optimized system prompt applied: …`가 안 뜨면 이 상태다).
- `beamMaxTokens` — Ollama beam의 `maxTokens`가 131072를 넘으면 quick·기억회상 호출이 400으로 실패한다.
- `presetHeader` — 마지막 수동 확인 기록. 오래됐거나 없으면 gpt-6 계열 모델로 짧은 세션을 띄워 헤더 문구를 직접 확인하고 기록을 갱신한다.

근거: memory `notes/facts/2026-11-04-optimized-system-prompt-preset-fix.md`, `notes/facts/2026-11-04-ollama-beam-quick-compaction.md`.

## 추적 대상 (활성 6건)

- 수리 대상 4건: senpi #899 #913 #927, oh-my-openagent #6740.
- 유지 1건: senpi #912 (OPEN draft hold).
- 관찰 1건: oh-my-openagent #7268 (OPEN, 남의 PR이라 지켜보기만).

## 보고 형식 (한국어 1/2/3, 쉬운 말)

1. 핵심 결과: 바뀐 것만 한 줄씩. 단, 새 beta로 밀림·준비 상태 또는 조회 실패는 반드시 보고하고, 모두 없으면 "바뀐 거 없음".
2. 쉽게 말하면: 쪽지 비유 (밖의 쪽지=PR, 집안 물건=커스텀, 이사=업그레이드). 파일명·영어 금지.
3. 다음 권장 조치: 승인 필요한 것만 (리빌드 N건 시키면 별도 작업으로).

## 9개 스택 통합 점검 스크립트 (2026-12-28 추가 · 3일 자동 루틴 공용)

OMO 본체뿐 아니라 Doriterm·dori-superagent·CLI/MCP 도구 전체를 한 번에 점검할 때는 아래 0토큰 스크립트를 실행한다(Dori 본체 72시간 타이머 `OMO_UPDATE_AUDIT_3D`와 동일 스크립트):

```bash
node "<USER_HOME>/.omo-stable-500/home/.dori/scripts/omo-env-update-audit.mjs"
```

- 산출물: `<USER_HOME>/.omo-stable-500/home/.dori/state/update-audit/{latest.json, latest.md, history.jsonl}`.
- 점검 범위: `oh-my-openagent`, `senpi`, `doriterm`, `dori-superagent`, `agent-browser`, `agent-messenger`, `nlm`, `gflow`, `rust-blender-mcp` + `check-config-guards.mjs`.

## 주의

- `code-yeongyu` 계정의 sisyphus-bot 영어경고는 개발자 멘트가 아니다. 보고 시 "봇 경고"로 명시.
- `gh` 조회 실패 시 UNKNOWN으로 표기하고 다음 항목 계속 (1건 실패가 전체를 막지 않음).
- 기본 점검은 증거 스냅샷 저장 외 읽기 전용. 백업·설치는 각각 명시적 승인 후에만 수행하며, 제품 코드 수정·신규 구현 없음.
