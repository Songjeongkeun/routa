# 3단계: 저장소 청소

코드 동작은 바꾸지 않고, 저장소에 올라가 있으면 안 되는 파일을 빼고 문서 자리를 정리했습니다.

| 항목 | 전 | 후 |
| --- | --- | --- |
| 저장소가 관리하는 파일 | 271개 | 263개 (1·2단계에서 추가한 테스트·문서 제외) |
| 운영체제·편집기 임시 파일 | 5개 | 0개 |
| 사용자 프로필 이미지 | 2개 | 0개 (폴더만 유지) |
| 저장소 맨 위의 Word 문서 | 3개 | 0개 (`docs/planning/`으로 이동) |

## 저장소에서 뺀 파일

| 파일 | 이유 | 내 컴퓨터의 파일 |
| --- | --- | --- |
| `.DS_Store` 3개 | macOS가 자동으로 만드는 폴더 정보 파일 | 삭제 |
| `docs/~$ROUTA_경로탐색_발표자료.pptx` | PowerPoint를 열면 생기는 잠금 파일 | 삭제 |
| `docs/ROUTA_경로탐색_발표자료.pptx.inspect.ndjson` | 발표 자료를 분석한 도구 출력물 | 삭제 |
| `package-lock.json` (맨 위) | 맨 위에는 `package.json`이 없어 쓰이지 않는 빈 파일 | 삭제 |
| `.claude/launch.json` | 개인 개발 도구(Claude 미리보기) 설정 | 남김 |
| `Server/public/uploads/profiles/*.jpg, *.jpeg` | 사용자가 올린 프로필 사진(개인 데이터) | 남김 |

프로필 사진 폴더는 서버가 업로드 파일을 저장하는 곳이라 `.gitkeep`으로 폴더만 남겼습니다.
이 파일들은 지난 커밋 기록에는 그대로 남아 있습니다. 기록에서도 지우려면 기록을 다시 쓰는 별도 작업이 필요합니다.

## `.gitignore` 보강

- `.env.example`을 무시 목록에서 뺐습니다. 이전에는 이미 올라간 파일이라 추적은 됐지만, 규칙상 무시 대상이라 새로 만들면 올라가지 않는 상태였습니다. 실제 키 없이 형식만 담겨 있는 것을 확인했습니다.
- `.env.*` (예: `.env.local`)를 무시합니다.
- Office 잠금 파일(`~$*`), 개인 도구 설정(`.claude/launch.json`, `.claude/settings.local.json`), 업로드된 프로필 사진을 무시합니다.

## 문서 자리 정리

| 전 | 후 |
| --- | --- |
| `기획서 최종안_v3.docx` (맨 위) | `docs/planning/기획서 최종안_v3.docx` |
| `요구사항 정의서.docx` (맨 위) | `docs/planning/요구사항 정의서.docx` |
| `서비스 화면 목록 및 사용자 흐름 정의서.docx` (맨 위) | `docs/planning/서비스 화면 목록 및 사용자 흐름 정의서.docx` |
| `docs/ROUTA_경로탐색_발표자료.pptx` | `docs/presentation/ROUTA_경로탐색_발표자료.pptx` |
| `docs/ROUTA_경로탐색_발표자료/slide-*.png` | `docs/presentation/slides/slide-*.png` |
| `docs/route-recommendation-presentation-guide.md` | `docs/presentation/route-recommendation-presentation-guide.md` |

옮긴 파일을 가리키던 곳(`README.md`, `PROJECT_STRUCTURE.md`, `docs/Semi_Project_역할분배/전체_구조_ ROUTA_API_STRUCTURE.md`)도 새 위치로 고쳤습니다.

## 확인

| 명령 | 결과 |
| --- | --- |
| `npm --prefix Server run check` | 통과 |
| `npm --prefix Server test` | 19/19 통과 |
| `npm --prefix Client run lint` | 통과 |
| `npm --prefix Client run build` | 통과 (`index-*.js` 653.9 kB, 1단계와 같음) |
