# R04 데이터 상주형 H07 계산

기준은 P03 5aa3cffd6e78b3154f8802ea5a8162fbed5509a1 및 A팀 예약 HEAD 8401684b193df49eb4869e3a207da8551a5ad546이다. 빌드는 P03 생성물 5개의 SHA-256을 대조한 뒤 A팀 디렉터리 안에 사본을 생성한다. 기존 원본과 저장 형식은 기준판을 사용한다.

## 실행 경계

1. P03 SoA의 독점 세대에서 환경, 시설, 시장을 기존 순서대로 열고 관측을 만든다.
2. H07 지원 조건에서만 각 개인을 안정된 슬롯에 배치한다. 조정자는 68개 Float64 필드 중 달라진 주소와 값을 전송한다. 현재 형식은 최대 2,048명의 P03 실험 전체를 지원한다. 한 워커에는 하나의 활성 replica와 한 요청만 둔다.
3. 워커는 입력 해시, 소유 토큰, revision, 행 개수, 주소 범위를 검사하고 워커 내부 replica를 갱신한다. 값은 transfer 가능한 ArrayBuffer가 소유한다. 공유 버퍼는 사용하지 않는다. SAB를 적용하는 후속 구현에서도 하드웨어 읽기 전용 보장은 없다.
4. 워커는 원본 rankH07과 동일한 정렬을 수행하고 숫자 배열로 반환한다. 조정자는 토큰, 해시, 결과 수와 형식을 확인한다. 원본 propose가 전체 입력을 검증하고 UTF-16 ID 순으로 의도를 만들며, 시장은 기존 회전 순서로 처리한다.
5. 영수증 검증은 권위 상태에서 원본 propose를 다시 실행한다. R04는 기존 영수증 검증에 더해 모든 대안의 필드와 값을 비교한다. 해시가 일치해도 잘못된 결과를 발견하면 SoA 트랜잭션을 롤백한다. 시장·인간·물질·시간은 기존 조정자만 갱신한다.
6. 정상 종료 후에만 완전한 P03 저장본을 노출한다. 실패하면 워커를 종료하고 다음 실행에서 새 토큰으로 복제본을 형성한다. 취소는 해당 구간 전체를 폐기한다. 장치 장애 시 명시적 순차 복구 경로가 P03으로 동일 구간을 재계산한다.

## 필드 및 값 표현

| 구간 | 내용 |
| --- | --- |
| 0–7 | 생존, 건강, 기술, 체격 배율, 위험 회피, 인내, 스트레스, 에너지 결핍 |
| 8–37 | rankH07 행동 10종의 성공, 실패, 가치. 정상 연속 갱신에서는 updateH07의 직전 선택에 해당하는 신념만 다시 읽는다. |
| 38–49 | 순서를 보존한 기억 12개. 행동, A/B 장소, 수락 여부를 작은 정수로 함께 기록한다. 0은 빈 슬롯이다. |
| 50–67 | 물·휴식 결핍, 지역, 교육, 식사 제한, 인접 지역·위험, 일자리 상태·임금, 나이, 물·식량, 지역 재고, 위험, 현금·수수료·식량 단가 |

숫자는 FP64로 유지한다. 일부 선택적 관측에서 +Infinity는 누락, -Infinity는 null이다. 원본 유한 값은 예약값과 충돌할 수 없다. 현재 P03은 개별 시장 호가 배열을 생성하지 않으므로 그 배열이 있는 입력은 원본 순차 경로로 복구할 범위다. 학교와 일자리 플래그는 유효한 원본 불리언을 사용한다. A/B 외 장소는 후보에서 거부한다. 새 사람은 슬롯을 추가한다. 새 세션, 행 제거·재정렬, 세대 불연속, 오류 시 전체 초기화가 일어난다. 사망행에서는 생존 표지만으로 결정을 제외한다. 시장과 생활 루프의 정렬은 원본이 담당하고, ID는 워커에서 수치화하거나 변경하지 않는다.

작업 선후 관계와 FIFO 완료 표기는 기존 P04 DAG·워커 풀을 사용한다. 각 shard는 replica를 소유한 워커에 고정한다. 따라서 replica를 무단 이동시키는 작업 훔치기를 사용하지 않는다. 성능 게이트에서 승인받은 동일 호스트측 보정 자료가 없으면 자동 경로 결정은 순차다. 루프백 브라우저 진단의 `?resident`는 격리된 후보를 시험하기 위한 명시적 선택이다. `?resident&auto`는 수락 자료가 없을 때 실제 P03 순차 경로로 계산한다.

## 재현

이 디렉터리의 실험은 clean checkout에서 저장소 루트로 실행한다. Node 22를 사용한다. 권위 원본 파일은 수정할 필요가 없다.

```bash
bash experiments/mvp15-p04/build.sh
node --max-old-space-size=1280 experiments/mvp15-p04/prepare.mjs /path/to/unpacked-P03-evidence
node --test experiments/mvp15-p04/resident-wire.test.mjs
node --max-old-space-size=1280 experiments/mvp15-p04/resident-faults.mjs
node --max-old-space-size=1280 experiments/mvp15-p04/resident-exact.mjs 1
node --max-old-space-size=1280 experiments/mvp15-p04/resident-exact.mjs 2
node --test --test-concurrency=1 standalone/*.test.mjs tests/*.test.mjs
node --test experiments/mvp15-p02-soa/test.mjs
bash experiments/mvp15-p04/resident-matrix.sh r04-matrix
node experiments/mvp15-p04/resident-compare.mjs r04-matrix
node experiments/mvp15-p04/resident-server.mjs
```

브라우저 자동 시험은 Playwright 및 @sparticuz/chromium 패키지가 설치된 절대 디렉터리를 `resident-browser.mjs`의 첫 인자로, 출력 경로를 둘째 인자로 받는다. 4워커는 논리 CPU와 실효 CPU quota가 각각 5 이상인 호스트가 필요하다. 브랜치 복구는 기록된 기준 SHA 체크아웃 또는 증거 묶음의 패치·번들로 가능하다.
