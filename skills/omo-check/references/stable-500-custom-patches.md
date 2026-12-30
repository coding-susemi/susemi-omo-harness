# Stable-500 커스텀 관리 (연결 안내)

관리 대상 목록과 업데이트 규칙은 2026-10-21에 중앙 저장소로 옮겼다. 이 파일에 목록을 다시 쓰지 않는다.

- 유일한 원장: `<USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/PATCHES.md`
- 행별 업데이트 규칙: `<USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/UPDATE-RULES.ko.md`
- 새 공식판 격리 평가 기록: `<USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/evaluations/`
- 검사: `node <USER_HOME>/orca/projects/piomo-orchestration-source/custom-layer/check-patches.mjs --strict --json`
  - exit 0 pass, 1 fail(업데이트 중단), 3 incomplete(미검증 줄마다 처리 기록)
  - 파일 존재·해시·로드·기능은 별개다. 이 검사는 새 프로세스의 로드·동작을 보증하지 않는다.
- 원장에 없는 새 사용자 확장을 발견하면 원장과 검사기에 같은 이름의 행을 추가한다(strict가 누락을 실패로 보고한다).

## 로컬 전용 메모 (공개 저장소에 옮기지 않음)

- user-config-selection: 2026-10-18 ollama modelOverrides 21종 maxTokens 일괄(16384→min(393216,ctx)) —
  엔진 기본 16384 절단(딥시크 세션) 수리. 업데이트 때 이 재정의가 보존됐는지 확인한다.
