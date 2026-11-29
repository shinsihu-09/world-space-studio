# Work/Codex 이관 — Understand Anything 시범 실행
목적: 세계 제작실의 U09 코드 이해 및 영향도 분석. 실제 시뮬레이션 개발 및 배포와 독립된 작업.
대상: https://github.com/shinsihu-09/world-space-studio
기준 커밋: 912a6bf5f02628cd486884593dfc517ece737323 (U08 승인본).
Drive: https://drive.google.com/drive/folders/1nHZVMRDmKMwvelRK1I9mDqSQV2972J1m
먼저 experiments/unified/U09-UA-PILOT.md 및 U09-IMPORT-BASELINE.json을 읽는다.
1. Codex 실행 가능 여부와 격리된 작업 환경 확보 여부 확인. 불가 시 실제 설치/실행 미실시로 보고한다.
2. 공식 https://github.com/Egonex-AI/Understand-Anything 의 정확한 커밋, 설치 스크립트, 의존성 및 스킬 지침을 확인하고 고정한다. 검토 없이 원격 스크립트 파이프 실행 금지.
3. 폐기 가능한 별도 프로필·복제본에서만 도구 설치. 비밀정보, 원본 래스터, 사용자 데이터, 운영 배포 토큰 제외. 외부 LLM으로 코드가 전달되는 방식 확인 후 허용된 소스만 분석.
4. 설치한 버전의 공식 명령을 확인하여 $understand 실행, 지식 그래프 및 분석 결과 생성. 필요하면 $understand-diff 검증. 실제 실행 로그를 확보한다.
5. 통합 핵심 파일 9개·직접 import 25개 기준과 대조: 누락, 오류, 의존 방향, 호출 관계, 아키텍처 설명, 변경 영향 분석, 비용/시간 기록. 기준 파일은 자체 정적 추출이며 공식 도구 출력이 아니다.
6. 원본 개발 브랜치/main 변경 금지. 생성물에 비밀정보가 없는지 검사하고 별도 브랜치 및 연결된 Drive 폴더에 원본/그래프/보고서/실행 로그 보존. 공개 배포 폴더에 그래프 넣지 말 것.
7. 완료 보고: 실제 설치 여부, 도구 버전 SHA, 분석 소스 SHA, 결과물 링크, 확인된 오류, 미검증, 향후 권장 활용법. 테스트 대체 금지. 이관 작업 후 일반 채팅으로 돌아와 결과를 전달한다.
