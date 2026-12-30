# DEPOT — 브라우저 1v1 / 2v2 FPS

햇빛이 드는 40×28 m 창고 아레나에서 AI 봇과 5라운드 선승으로 붙는 1인칭 슈터.
CPU 패스트레이서로 구워낸 라이트맵·앰비언트 프로브와 절차 생성 PBR 텍스처를 WebGL 2 셰이더로 그립니다.

- **라이브 온라인 데모 (Cloudflare Workers + Durable Objects)**: https://depot-fps.bbojock.workers.dev/
- 정적 미러 (GitHub Pages · 오프라인 봇전 전용): https://bbyojock.github.io/depot-fps/
- 스튜디오: https://bbojockstudio.pages.dev/

## 라이브 데모에서 되는 것

- **온라인 1v1 / 2v2** — Cloudflare Workers + Durable Objects(`Lobby`, `Room`) 권위 서버로 빠른 대전, 5자리 방 코드 대전, 재접속, 서버 봇 채우기, 전적(리더보드, `GET /api/leaderboard`)이 동작합니다. 메뉴에 `온라인 서버 연결됨`이 표시되고 온라인 버튼이 활성화됩니다.
- **오프라인 봇전 1v1 / 2v2** — 서버 없이도 바로 플레이됩니다. 첫 방문 뒤에는 서비스 워커가 모든 에셋을 캐시해 오프라인에서도 동작합니다.
- 그래픽 품질 4단계(낮음·중간·높음·최상), 봇 난이도 3단계, 마우스 감도 설정.

GitHub Pages 미러(`https://bbyojock.github.io/depot-fps/`)는 정적 사이트라 **온라인 빠른 대전·방 코드 대전·전적은 비활성화**되고 오프라인 봇전만 가능합니다. 온라인 기능은 위 Cloudflare Workers 데모를 사용하세요.

## GitHub Pages 배포

`main` 브랜치에 푸시하면 `.github/workflows/pages.yml`이 `npm ci` → `npm run build` 후 `dist/`를 GitHub Pages에 배포합니다. (저장소 Settings → Pages → Source: GitHub Actions)

OG 공유 이미지는 `public/og.jpg`를 빌드가 그대로 `dist/og.jpg`로 복사합니다.

## 구조

    shared/  맵, 결정론적 이동, 권위 매치 규칙, 봇   (클라이언트·서버 공용)
    client/  커스텀 셰이더 렌더러, 입력·예측·보간, 오디오, UI
    server/  Worker(세션·매치메이킹) + Durable Objects(Lobby, Room)
    baker/   C++ CPU 패스트레이서 (라이트맵, 앰비언트 큐브 프로브)
    tools/   절차적 PBR 텍스처(Sharp), 베이크 씬 내보내기
    public/assets/  구워진 lightmap.bin(9.4MB)·probes.bin·WebP PBR 텍스처
    public/og.jpg   Open Graph 공유 이미지
    .github/workflows/pages.yml  GitHub Pages 자동 배포 워크플로

## 실행

    npm install
    echo 'SECRET=아무-긴-문자열' > .dev.vars
    npm run build
    npm run server          # http://localhost:8787  (온라인 + 오프라인)

구워진 텍스처와 라이트맵이 `public/assets`에 들어 있어 바로 빌드됩니다.
맵(`shared/map.ts`)을 바꾸면 `npm run bake`(g++ 필요, 2코어 기준 약 8분)를 다시 실행하세요.

## Cloudflare 배포 (온라인 멀티플레이·전적 포함)

현재 라이브 배포: https://depot-fps.bbojock.workers.dev/ (Worker `depot-fps`, SQLite Durable Objects `Room`·`Lobby`)

    npm run build
    npx wrangler deploy
    npx wrangler secret put SECRET       # 세션 토큰 HMAC 서명용 32바이트 랜덤 시크릿 (저장소에 적지 않음)

## 테스트

    npm test                                   # 이동·충돌·발사 제한·봇 경기
    CHROME=/path/to/chrome node tests/play.mjs # 게임 서버 실행 중: 오프라인 + 2인 온라인
    node tests/offline.mjs                     # dist를 정적 서버(4173)로 띄운 상태
    node tests/shot.mjs http://localhost:8787 high

## 알려진 한계

- WebGPU 백엔드는 없고 WebGL 2만 지원합니다. 베이커는 네이티브 C++이며 WASM은 쓰지 않습니다.
- 맵은 1개입니다. 텍스처는 절차 생성, 캐릭터는 단순 도형 조합이라 실사 스캔 에셋 수준은 아닙니다.
- 오클루전 컬링, 텍스처 스트리밍, 원거리 LOD는 없습니다(맵이 작아 영향이 적습니다).
- 치트 방지는 기본 수준입니다. 서버가 위치·발사·탄약·입력 속도를 결정하지만,
  적 위치는 모두에게 전송되므로 월핵과 에임봇은 막지 못합니다.
- 전적은 Lobby Durable Object의 SQLite 저장소에 저장됩니다(`GET /api/leaderboard`). D1/KV는 쓰지 않습니다.
- 성능은 실제 GPU에서 측정하지 못했습니다.
- GitHub Pages 데모는 서버가 없어 오프라인 봇전만 가능합니다(온라인 대전·전적은 Worker 배포 필요).
