# 최소 육상 생태계 물질 이동 장부

연구 단계 1. 0단계에서 고정한 합성 두 구획 설정(trial-config.json)을 사용합니다.
`node --test experiments/unified/minimum-ecosystem/ledger.test.mjs`로 재실행합니다.

`openLedger(config, scenario)`로 초기 재고를 열고 `postDay(ledger, records)`로
하루 이동을 반영합니다. 각 레코드는 day, id, process, source, destination,
amounts를 받습니다. 구획 내부 끝점은 A/soilWater처럼 적고, 외부 끝점은
atmosphere 또는 drainage를 씁니다. amounts에는 waterKg, carbonKg,
nitrogenKg, phosphorusKg를 모두 명시합니다. 목록 순서대로 처리하고 실패한
날짜는 기존 상태에서 재시도할 수 있습니다.

결과의 dailyBalance와 cumulativeBalance는 저장소별, 구획별, 전체 영역별
유입·유출·잔차를 반환합니다. 고정 원소비는 하루가 끝날 때 확인하며, 낙엽은
원소별 양을 따로 누적합니다. 저장본은 시험 설정과 날짜별 이동 기록을 포함합니다.
복원 시 그 기록을 다시 적용합니다. 이 방식의 장기 실행 비용은 아직 측정하지
않았습니다.

90일 시험은 정해진 물질 이동을 적용한 장부 시험입니다. 식물 생산·분해·섭식은
후속 단계에서 계산합니다. 브라우저 조작 화면은 단계 5에서 연결합니다.

## 2단계 식물과 분해자
`stepPlantCycle(ledger, weatherByPatch)`는 하루 장부와 구획별 진단값을 반환합니다.
날씨를 생략하면 동결한 합성 일사·기온·강수를 사용합니다. 강수·배수와
증발산은 kg, 탄소·질소·인은 각각 kgC·kgN·kgP로 계산합니다. 물·열·빛·
무기 영양분으로 성장 한계를 정하며, 당일 분해가 돌려준 영양분은 다음 날부터
사용합니다. 합성 속도 상수는 plant-cycle.mjs의 rates에 있습니다. 동물 재고는
이 단계의 실험에서 움직이지 않습니다.

`node --test experiments/unified/minimum-ecosystem/*.test.mjs`로 장부와
식물 순환을 함께 검사합니다. 합성 평상시·가뭄·식생 초기 감소를 각각
90일 계산하고, 보고서에는 30일과 90일 생물량 및 질소·인 환원량이 기록됩니다.

## 3단계 육상 먹이망
`stepFoodWeb(ledger, weatherByPatch)`가 식물·분해자 이후 초식과 포식을 적용합니다.
먹이 밀도에 따른 섭식량을 가용량으로 제한합니다. 섭취한 물질은 성장, 호흡,
유기 잔여물로 나뉘고, 죽은 생물량은 낙엽 저장소로 돌아갑니다. 계수는 이
합성 시험용이며 개별 번식·공간 이동과 현장 보정은 별도 단계입니다.
`node --test experiments/unified/minimum-ecosystem/*.test.mjs`로 검증합니다.

## 4단계 장기·교란 시험
`node experiments/unified/minimum-ecosystem/food-web-trial.mjs OUTPUT_DIRECTORY`를
실행하면 두 구획 합계의 일별 CSV와 시나리오별 JSON을 만듭니다. 기준은
365일, 가뭄·20일차 식물 일부의 낙엽 전환·초기 식물 저하·포식자 제거
대조는 90일입니다. 가뭄은 고정 설정을 사용합니다. 나머지 교란은 해당
실험에만 적용합니다. 기준 기온·일사는 90일, 강수는 4일 주기로 반복합니다.
개체 환산량은 설정의 kgCPerIndividual을 사용한 진단이며 모형은 연속 생물량을
적분합니다. 한 개체 환산량 미만과 모형 내 생물량 0은 구분합니다.

## 5단계 생태계 관측 화면
`monitor.html`을 이 저장소를 정적으로 제공하는 서버에서 엽니다.
`node experiments/unified/minimum-ecosystem/build-monitor.mjs /path/to/monitor.html`은
설정과 모듈을 포함한 단일 파일을 생성합니다.
관측 화면은 기준·가뭄·초기 식생 감소를 지원하며, 구획별 생물량, 영양분,
하루 흐름과 장부 잔차를 확인할 수 있습니다. 저장본은 JSON이며, 복원하면
검증된 장부에서 생물량 시계열도 재구성합니다.
