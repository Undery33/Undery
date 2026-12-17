# 크리스마스 트리 Q&A

## 동작

- `/vrchat/christmas`에서 질문을 공개하면 장식이 한 개 생깁니다. 트리는 등록 순으로 11개씩 묶습니다. 처음 들어오면 마지막 트리가 열립니다. 장식을 누르면 질문과 답변을 확인할 수 있습니다.
- 질문 등록 후에는 해당 트리를 즉시 다시 불러옵니다. 다른 방문자는 창이 보이고 대화 상자가 닫혀 있을 때 15초마다 갱신합니다. 이전 트리를 보고 있는 방문자의 위치는 유지합니다.
- 공개 목록의 전체·답변 완료·내가 쓴 글은 최신순입니다. 닉네임은 선택 사항이며 12자, 질문은 200자, 답변은 1,000자까지 입력할 수 있습니다.
- 익명 작성자는 1년간 유효한 `HttpOnly` 쿠키로 구분합니다. DB에는 토큰의 SHA-256 해시를 저장합니다. 쿠키를 지우거나 브라우저를 바꾸면 작성자 권한이 이어지지 않습니다. 답변 전에는 수정할 수 있고 답변 후에도 삭제할 수 있습니다.
- `/christmas/admin`은 [기존 GitHub 소유자 로그인](admin-auth.md)을 사용합니다. 대기·완료·전체 목록에서 답변을 등록하거나 수정·삭제하고 질문을 내릴 수 있습니다. 질문 삭제와 내리기는 `removed_at`을 기록해 공개 목록 및 관리자 목록에서 제외합니다. 원본의 물리 삭제는 별도의 운영 작업입니다.

## 운영 적용

기존 PostgreSQL 연결 풀, `SITE_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `ADMIN_GITHUB_ID`를 재사용합니다. GitHub 콜백은 `/api/auth/github/callback`입니다. `BIRTHDAY_MEMO_ENABLED=false`이면 현재 공용 연결과 인증을 사용하는 서비스가 중지됩니다. 접속 정보는 보호된 운영 설정에서만 전달합니다.

1. 배포 전 대상 DB와 백업을 확인합니다. 같은 이름의 다른 스키마가 있다면 먼저 소유자와 테이블 정의를 검토합니다. 아래 명령은 기존 접속 설정이 준비된 환경에서 실행합니다.
2. 마이그레이션 역할로 `psql -X -v ON_ERROR_STOP=1 -f src/lib/christmas-migration.sql`을 실행합니다. `christmas.questions`와 `christmas.rate_limits`만 추가합니다. 웹 요청과 서버 시작 과정에서는 DDL을 실행하지 않습니다.
3. 역할이 다를 경우 앱에 `christmas` 스키마의 USAGE, `questions`의 SELECT·INSERT·UPDATE, ID 시퀀스의 USAGE, `rate_limits`의 SELECT·INSERT·UPDATE·DELETE만 부여합니다.
4. **앱 역할**로 `psql -X -v ON_ERROR_STOP=1 -f scripts/verify-christmas.sql`을 실행합니다. 트랜잭션 안에서 음수 테스트 ID로 등록과 답변, 요청 제한 표 접근을 검사한 뒤 ROLLBACK합니다. 공개 글과 시퀀스에는 영향을 주지 않습니다.
5. 배포 후 익명 GET `/api/christmas/questions`의 `ok`와 목록을 확인합니다. 관리자 API의 미로그인 GET은 설정이 정상일 때 401입니다. 실제 소유자 계정으로 로그인해 `/christmas/admin` 복귀와 로그아웃을 확인합니다.
6. 롤백 시 직전 앱 이미지를 복원하고 새 스키마와 메시지는 보존합니다. 운영 백업 범위에 `christmas`도 포함합니다.

## 요청 보호 및 검증

- 컨테이너의 `/vrchat/christmas` 하위 경로는 Next가 제공합니다. 공개 POST는 `/api/christmas/questions`, 관리 POST는 `/api/christmas/admin`으로 한정합니다. 호스트 프록시가 `X-Real-IP`를 실제 클라이언트 주소로 덮어쓰고 컨테이너가 루프백으로 제한된 경우에만 `BIRTHDAY_MEMO_TRUST_PROXY=true`를 사용합니다. 신뢰 설정이 없으면 주소별 제한을 모든 방문자가 공유합니다.
- 공개 쓰기는 주소당 분당 10회, 전체 분당 60회로 제한합니다. 동일 작성자의 같은 요청 ID를 재전송하면 중복 등록하지 않습니다. 다른 작성자의 접근이나 오래된 수정 번호는 409로 거부합니다. 관리 쓰기는 소유자 세션과 Origin, CSRF 토큰을 함께 검사합니다.
- `npm run check`로 정적 검사와 테스트를 실행합니다. `CHRISTMAS_TEST_DATABASE_URL`에 **격리된 테스트 DB**의 접속 정보를 주입하면 임의의 테스트 스키마에서 PostgreSQL 통합 검사를 추가로 실행하고 해당 스키마만 정리합니다.
- `npm run build` 후 `npm run test:integration`으로 정적 리소스와 답변 페이지 인증을 확인합니다. Linux에서 `python3 -m unittest discover -s tests/container -v`로 프록시 경로와 컨테이너 구성을 검사합니다.
