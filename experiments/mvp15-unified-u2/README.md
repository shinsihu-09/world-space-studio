# U2 P03 인구·관측 연결 후보

P03의 기존 저장 API와 순차 tick을 한 로컬 세션으로 연다. 인구와 가구를 native ID, cell 및 기존 지갑으로 읽어 집계하고 C008 관측 채널에 해당 세대의 엔진 영수증을 전달한다. 관측자는 본인에게 바인딩된 read()만 받는다. 로컬 진단 화면은 전체·지역별 인구와 가구 수 및 저장 세대만 읽는다. 가구 지갑은 기존 개인 지갑 합계이며 별도 자산 계정이 생기지 않는다.

P03이 저장 및 tick의 권위를 갖는다. 동기 advanceOne은 요청 세대를 확인한 뒤 P03의 다음 상태를 계산한다. C008이 다음 세대와 영수증을 검증한 뒤 인구 집계와 세션의 원본 참조를 함께 공개한다. save는 기존 P03 직렬화를 호출한다. 외부에서 영수증을 주입하는 API는 없다. 세션을 다시 열면 관측자 바인딩을 새로 발급한다. C008의 관측·신념 세션 자체는 P03 저장 포맷에 포함시키지 않는다.

U2의 인구 조회는 U1에서 검증한 B007 native 의미를 따르며 별도 Python B007 도구로 대조한다. P05 숫자 인구 권위, 정수 단위 이관, P04 병렬 경로, 실제 좌표·거리·시야, 런타임의 운영 편입은 후속 게이트 대상이다. 관측은 C008의 기본 상한인 128개를 사용하고 한 번 열린 세션의 구독 생명주기는 C008 계약을 따른다.

## 재현

Node 22로 저장소 루트에서 실행한다. 깨끗한 U2 체크아웃에서 C008 고정 커밋을 가져온 뒤 빌드한다. 아래 checkpoints 경로는 인계 원장에 기록된 P03 90일 ZIP을 로컬에서 푼 경로다.

```sh
git fetch origin a5e1269855832528403a11c0aee2cd9b3e60795b
bash experiments/mvp15-unified-u2/prepare.sh
timeout 120s node --max-old-space-size=1024 experiments/mvp15-unified-u2/verify.mjs /path/to/checkpoints
node experiments/mvp15-unified-u2/diagnose.mjs /path/to/checkpoints/human-90.json
```

진단 서버는 localhost에서 임의 포트로 열린다. 콘솔에 표시되는 주소를 사용한다. 종료 후 원상 복구는 U2 작업 트리를 닫고 검증된 P03 커밋 5aa3cffd6e78b3154f8802ea5a8162fbed5509a1에서 기존 P03 복원 경로를 사용하는 방식이다.
