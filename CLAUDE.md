# sleeplog

먼저 읽을 문서: `docs/기획서.md`

- 아이폰 Safari "홈 화면에 추가"로 쓰는 정적 웹앱(PWA). 순수 HTML/CSS/JS, 빌드 도구 없음.
- 파일: `index.html`(마크업) / `style.css` / `app.js`(로직) / `sw.js`(오프라인 캐시) / `manifest.json`.
- 기록은 폰 localStorage(`sleeplog.v1`)에만 있다. 데이터 형식을 바꾸면 기존 데이터 이전 코드를 같이 넣는다.
- 파일을 고치면 `sw.js`의 `CACHE` 버전을 올린다.
