# 데스크셰어 (책상 공유 예약 PWA)

서울, 경기 등 여러 지역 사무실의 책상을 찾아 기간과 시간으로 예약하는 앱입니다.
핸드폰에서는 홈 화면에 설치해 앱처럼 쓰고, 사무실 PC에서는 같은 주소를 브라우저로 엽니다.

## 기능
- 자리 찾기: 지역 → 건물 → 층 → 실 → 책상 번호로 검색, 층별 배치도에 빈자리/예약됨/사용중/내 자리 표시
- 예약: 시작일~종료일, 매일 시작~종료 시간. 같은 책상 중복 예약과 한 사람이 같은 시간에 두 자리 잡는 것을 서버에서 막음
- 예약 시간이 끝나면 자동으로 빈칸 (서버가 매 분 모든 화면에 알림)
- 사용 종료: 누르는 즉시 자리가 비고 다른 사람 화면에도 바로 반영 (실시간)
- 내 예약: 사용중 / 예정 / 지난 예약, 예약 취소
- 배치 편집 (관리자): 실·책상 끌어 놓기, 좌석 번호 자동 매기기, 도면 이미지 업로드, 건물·층 추가/수정/삭제
- PWA: 홈 화면 설치, 오프라인일 때도 앱 화면은 열림

## 실행
Node.js 22.13 이상만 있으면 됩니다. 설치할 패키지가 없습니다 (DB는 Node 내장 SQLite).

```bash
ADMIN_PIN=원하는번호 npm start     # http://localhost:8080
```

| 환경변수 | 기본값 | 설명 |
|---|---|---|
| `PORT` | 8080 | 포트 |
| `ADMIN_PIN` | 자동 생성 (`data/admin-pin.txt`) | 배치 편집에 들어갈 때 쓰는 관리자 PIN |
| `DATA_DIR` | `./data` | DB 파일과 도면 이미지 저장 위치 (백업 대상) |
| `TZ` | Asia/Seoul | 예약 시간 기준 시간대 |
| `SEED` | 1 | `0`이면 첫 실행 때 샘플 사무실 구조를 만들지 않음 |

Docker:
```bash
docker build -t deskshare .
docker run -d -p 8080:8080 -e ADMIN_PIN=원하는번호 -v deskshare-data:/data deskshare
```

## 배포할 때 꼭 필요한 것
- **HTTPS 주소**: 핸드폰에 앱으로 설치하려면 https가 필요합니다 (localhost는 예외).
  사내 서버라면 Nginx/IIS 등 리버스 프록시에 인증서를 붙이고, 클라우드라면 Render, Railway, Fly.io처럼 HTTPS를 자동으로 붙여 주는 곳을 쓰면 됩니다.
- **영구 저장소**: `DATA_DIR`이 재시작 후에도 남는 디스크여야 예약이 사라지지 않습니다.
- 리버스 프록시를 쓰면 `/api/events`(실시간 알림)의 버퍼링을 꺼 주세요 (Nginx: `proxy_buffering off;`).

## Railway에 배포하기
1. https://railway.com 에 GitHub 계정으로 로그인 (Hobby 플랜, 월 5달러 정도)
2. New Project → Deploy from GitHub repo → `deskshare-app` 선택 (`railway.json`과 Dockerfile을 자동으로 사용)
3. 서비스의 Variables에 `ADMIN_PIN` 추가 (관리자 PIN)
4. 서비스에 Volume 추가, Mount path는 `/data` (예약 DB와 도면 이미지가 여기 저장됨. 없으면 재배포 때 데이터가 사라짐)
5. Settings → Networking → Generate Domain 으로 https 주소 받기
6. 이후 main 브랜치에 올라가는 변경은 자동으로 다시 배포됨

서버는 한 대(replica 1)로 운영해야 합니다. DB가 서버 디스크의 SQLite 파일이라 여러 대로 늘리면 예약이 나뉩니다.

## 설치 방법 (사용자 안내)
- 안드로이드 크롬: 주소 접속 → 화면 아래 "앱으로 설치" 버튼 또는 메뉴 → "홈 화면에 추가"
- 아이폰 사파리: 주소 접속 → 공유 버튼 → "홈 화면에 추가"
- PC 크롬/엣지: 주소창 오른쪽 설치 아이콘 (설치 안 하고 그냥 써도 됨)

## 로그인
지금은 처음 접속할 때 이름과 소속만 입력합니다 (기기마다 저장). 사내 SSO 연동은 나중 단계입니다.

## 구조
- `server.js`: HTTP 서버, REST API, SQLite, 실시간 알림(SSE)
- `public/index.html`, `app.css`, `app.js`: 화면
- `public/sw.js`, `manifest.webmanifest`, `icons/`: PWA
