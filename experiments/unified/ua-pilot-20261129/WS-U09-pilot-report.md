# 세계 제작실 U09 Understand Anything 시범 검증

**판정은 제한 도입입니다.** 통합 세계의 아키텍처를 파악하고 변경 검토를 시작하는 데 활용할 수 있습니다. 소스의 동적 import, 메시지 핸들러 및 중첩 함수와 관련된 변경은 원문과 기존 회귀 테스트로 확인해야 합니다.

## 실행 환경과 범위

| 항목 | 확인 내용 |
| --- | --- |
| 분석 소스 | World Space Studio `912a6bf5f02628cd486884593dfc517ece737323` |
| 비교 기준 | U09 `059bdf823d480452a2ebf96d7bb4d244d3c7957c`의 `U09-IMPORT-BASELINE.json` |
| 설치 도구 | Egonex-AI Understand Anything `b232f356446295e4eaa05b9b285e08ce5cd5e8a0`, 스킬 패키지 2.9.8 |
| 실행 환경 | Codex CLI 0.172.0-alpha.2, Node 24.22.3, pnpm 11.25.0 |
| 분석 범위 | 핵심과 직접 의존 경로의 공개 파일 22개. JavaScript 19개, HTML·CSS 2개, 설정 1개 |
| 출력 | 노드 113개, 관계 244개, 레이어 6개, 안내 단계 7개, 파일 설명 상세 21개·개요 1개 |
| 기록 시간 | 809초, 사전 검토·설치부터 대시보드 검증까지 1073초 |
| 비용 | 실행별 LLM 토큰 및 청구액 집계값은 확인할 수 없었습니다. 별도 API 키나 별도 모델 제공자 연결은 사용하지 않았습니다. |

설치 스크립트와 잠금 파일을 검토한 뒤 고정한 복제본에서 공식 설치 스크립트를 실행했습니다. 잠금 파일 기반으로 라이프사이클 스크립트 없이 의존성을 설치하고 공식 코어의 TypeScript 빌드를 완료했습니다. 공식 파일 스캔, 구조 추출, 배치 병합, 유효성 검증 및 지문 생성을 실제 실행했습니다. 한국어 설명은 현재 Codex 세션과 공식 에이전트 지침을 적용한 에이전트가 생성했습니다.

별도 CLI는 비로그인 상태였으며 새 스레드 생성에서 중첩 격리 설정 오류가 발생했습니다. 그 제약은 CLI 시험 로그에 남겼습니다. 현재 Codex에서 설치 버전의 공식 지침과 보조 프로그램으로 `$understand --full --language ko --no-auto-update` 절차를 수행했으며, 새 CLI에서 명령을 직접 실행하는 방식은 확인되지 않았습니다.

모델 입력은 해시를 검증한 22개 공개 파일과 그 분석 부산물로 제한했습니다. 원본 래스터로 이어지는 데이터 모듈 5개, 프로젝트 밖 데이터, 자격 증명은 입력에서 제외했습니다. 구조 분석은 로컬에서 실행했고 의미 분석은 이 Codex 세션의 모델을 사용했습니다. 릴리스 도구가 제공하는 별도의 호스팅 서비스로 자료를 전송하지 않았습니다.

[공식 설치 스크립트](https://github.com/Egonex-AI/Understand-Anything/blob/b232f356446295e4eaa05b9b285e08ce5cd5e8a0/install.sh) · [공식 분석 절차](https://github.com/Egonex-AI/Understand-Anything/blob/b232f356446295e4eaa05b9b285e08ce5cd5e8a0/understand-anything-plugin/skills/understand/SKILL.md)

## 정확도

| 기준 | 결과 |
| --- | --- |
| 핵심 파일 | 9/9 |
| 기준의 직접 import | 23/25 |
| 핵심 파일의 추가 import·역방향 import | 0개·0개 |
| 지정 범위 전체의 직접 import | 30/32 |
| 중요 함수 호출 표본 | 3/12 |
| 그래프 스키마 | 통과 |
| 확인한 의존성 누락 유형 | 문자열 리터럴을 인자로 받는 동적 `import()` 2개 |

TypeScript AST로 기준 import 25개를 독립 재확인했습니다. 공식 스캐너에서 다음 두 동적 import를 놓쳤고, 최종 그래프의 `imports`에도 반영되지 않았습니다. UI 쪽 관계는 `depends_on`에서 찾을 수 있습니다.

- `preview/unified-core.js:26` → `preview/earth-public-inputs.js`
- `preview/unified-ui.js:106` → `preview/earth-public-inputs.js`

함수 호출 표본 12건은 요청 접수, 저장·복원, 계산, 시계열 경로에서 골랐습니다. 그래프에 호출 관계가 직접 표현된 표본은 다음입니다.

- `preview/unified-checkpoint.js:47` → `createUnifiedManager`
- `preview/unified-store.js:29` → `restoreCheckpoint`
- `preview/unified-ui.js:137` → `metricSeries`

Worker의 익명 `self.onmessage`와 통합 관리자 내부의 중첩 `dispatch`가 독립 함수 노드로 빠졌습니다. 이 범위의 실제 호출은 그래프 관계만으로 따라가기 어렵습니다. 개별 파일 근거가 약한 `package.json`의 `configures` 관계 2개는 패키지 전체의 ESM 설정으로 해석해야 합니다.

[U08 승인 소스](https://github.com/shinsihu-09/world-space-studio/tree/912a6bf5f02628cd486884593dfc517ece737323) · [독립 비교 기준](https://github.com/shinsihu-09/world-space-studio/blob/059bdf823d480452a2ebf96d7bb4d244d3c7957c/experiments/unified/U09-IMPORT-BASELINE.json)

## 아키텍처와 활용 검증

그래프 레이어는 브라우저 조작·표시 · Worker 실행·저장 복원 · 통합 계산·지역 모델 · 지구 물리 계산·관측 · 지구 입력 해석 · 프로젝트 설정입니다. UI가 Worker를 만들고 승인 표본을 그래프와 CSV에 쓰는 과정, Worker가 저장·복원과 명령 전달을 맡는 과정, 통합 관리자가 지구 물리·지역 자원·생태·마을 계산을 연결하는 과정을 소스에서 대조했습니다. 구간 표본은 보존 검사를 통과한 계산에서 추가됩니다.

대시보드 접속·그래프 표시·파일 검색·선택을 Chromium에서 확인했습니다. 인증용 임시 문자열은 보관 기록에서 삭제했습니다. 브라우저가 막은 호스트가 있으면 검증 JSON에 기록했습니다.

[UI Worker 연결](https://github.com/shinsihu-09/world-space-studio/blob/912a6bf5f02628cd486884593dfc517ece737323/preview/unified-ui.js#L80-L96) · [Worker 저장·복원](https://github.com/shinsihu-09/world-space-studio/blob/912a6bf5f02628cd486884593dfc517ece737323/preview/unified-worker.js#L13-L30) · [계산 및 시계열 기록](https://github.com/shinsihu-09/world-space-studio/blob/912a6bf5f02628cd486884593dfc517ece737323/preview/unified-core.js#L105-L119)

## 변경 영향 시범

격리 복제본에서 `unified-history.js`의 `RAW_LIMIT`을 1440에서 1441로 바꿨습니다. 공식 `$understand-diff` 절차의 1단계 인접 관계로 직접 사용 파일 `preview/unified-core.js`, `preview/unified-ui.js`를 찾았습니다. 변경 노드 8개와 인접 영향 노드 4개를 대시보드용 오버레이로 저장했습니다. 그래프는 변경 전 커밋의 것이므로 작업 트리 변경 경고를 적용했습니다. 확인 후 파일을 승인 소스의 바이트로 되돌렸습니다.

추가로 소스에서 `unified-checkpoint.js`가 시계열 전체의 해시를 체크포인트에 포함한다는 점을 확인했습니다. 보관 한계를 넘긴 시점에 변경 전후 재생 결과가 달라지면 복원 호환성에 영향을 줄 수 있습니다. 이 경로는 그래프의 직접 변경 영향 밖에 있으므로 별도로 검토해야 합니다.

[시계열 보관 한계](https://github.com/shinsihu-09/world-space-studio/blob/912a6bf5f02628cd486884593dfc517ece737323/preview/unified-history.js#L3) · [체크포인트 이력 해시](https://github.com/shinsihu-09/world-space-studio/blob/912a6bf5f02628cd486884593dfc517ece737323/preview/unified-checkpoint.js#L59-L76)

## 도입 범위

신규 작업 전에 파일 역할과 직접 import 탐색에 사용하시고, 저장·복원과 동적 호출이 걸린 변경에는 소스 대조와 회귀 테스트를 유지해 주세요. 이 시범은 U08 승인 소스의 제한 범위로 수행했습니다. 전체 저장소의 그래프 커버리지, 자동 증분 갱신, 실제 시뮬레이션 실행·복원 동작은 이번 검증 범위 밖입니다.

비교 수치, 실행 시각, 설치 오류와 재시도, 공개 파일 목록과 해시를 함께 보관했습니다. 배포 절차를 실행한 기록은 없습니다.
