# DEPOT — 브라우저 1v1 / 2v2 FPS

- **라이브 온라인 데모 (Cloudflare Workers + Durable Objects)**: https://depot-fps.bbojock.workers.dev/
- 정적 미러 (GitHub Pages · 오프라인 봇전 전용): https://bbyojock.github.io/depot-fps/
- 스튜디오: https://bbojockstudio.pages.dev/

## 실행
    npm install
    echo 'SECRET=아무-긴-문자열' > .dev.vars
    npm run build
    npm run server          # http://localhost:8787  (온라인 + 오프라인)

구워진 텍스처와 라이트맵이 `public/assets`에 들어 있어 바로 빌드됩니다.
맵(`shared/map.ts`)을 바꾸면 `npm run bake`(g++ 필요, 2코어 기준 약 8분)를 다시 실행하세요.

## Cloudflare 배포
현재 라이브 배포: https://depot-fps.bbojock.workers.dev/ (Worker `depot-fps`, SQLite Durable Objects `Room`·`Lobby`)

    npx wrangler login
    npm run deploy
    npx wrangler secret put SECRET

## 테스트
    npm test                                              # 6개 맵 이동·사격·폭발물·투표·봇 경기
    npm run server                                        # 아래 두 개는 서버 실행 중에
    node --experimental-strip-types tests/server.mjs      # 상점·투표·승리 크레딧 (새 계정 사용)
    CHROME=/path/to/chrome node tests/ui.mjs              # 배포 빌드: 콘솔 훅 없음, 상점 구매
    VITE_TEST=1 npx vite build                            # 아래는 테스트 빌드 필요
    CHROME=/path/to/chrome node tests/online.mjs          # 브라우저 온라인 접속
    CHROME=/path/to/chrome node tests/effects.mjs <주소>  # 물 반사·그림자 화면 캡처
    CHROME=/path/to/chrome node tests/tour.mjs <주소> maps|guns
배포 전에는 반드시 `VITE_TEST` 없이 다시 빌드하세요.

## 모바일
터치 기기에서는 자동으로 터치 조작이 켜지고 그래픽 기본값이 "낮음"이 됩니다. 가로 화면으로 플레이하세요.

## GitHub Pages 미러
`main` 브랜치에 푸시하면 `.github/workflows/pages.yml`이 `npm ci` → `npm run build` 후 `dist/`를 GitHub Pages에 배포합니다. 미러는 정적 사이트라 온라인 대전·상점 계정은 Workers 배포에서만 동작합니다. OG 공유 이미지 `public/og.jpg`는 빌드가 `dist/og.jpg`로 복사합니다.

## 게임 규칙
- 맵 6종: 창고, 항만, 시가지, 사막 기지, 지하 벙커, 설원 연구소. 매치 시작 때 투표하며 표가 많을수록 뽑힐 확률이 올라갑니다.
- 슬롯: 1 주무기, 2 보조무기, 3 근접, 4 투척, 5 장비(C4).
- 시작 크레딧 1000, 온라인에서 사람 상대에게 매치를 이기면 +600. 가격은 `shared/weapons.ts`.
- 오프라인 연습은 모든 무기를 쓸 수 있습니다.

## 구조
    shared/  맵, 무기표, 결정론적 이동, 권위 매치 규칙, 봇   (클라이언트·서버 공용)
    client/  커스텀 셰이더 렌더러, 총기 모델, 입력·예측·보간, 오디오, UI
    server/  Worker(세션·계정·매치메이킹) + Durable Objects(Lobby, Room)
    baker/   C++ CPU 패스트레이서 (라이트맵, 앰비언트 큐브 프로브)
    tools/   절차적 PBR 텍스처(Sharp), 베이크 씬 내보내기

## 알려진 한계
- F12·개발자 도구는 웹페이지가 완전히 막을 수 없습니다. 단축키만 차단하고 콘솔 훅을 제거했으며,
  크레딧·보유 무기·피해 판정은 서버가 결정합니다.
- 계정은 브라우저(localStorage)에 묶입니다. 저장 데이터를 지우면 크레딧도 사라집니다.
- 계정 두 개로 서로 져 주는 방식의 크레딧 파밍은 막지 못합니다.
- 적 위치는 모두에게 전송되므로 월핵과 에임봇은 막지 못합니다.
- WebGL 2만 지원합니다. 텍스처와 모델은 코드로 생성해 실사 스캔 에셋 수준은 아닙니다.
- 성능은 실제 GPU에서 측정하지 못했습니다.
