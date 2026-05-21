# 서울 지붕 태양광 랭킹 MVP

VWorld 지도 타일과 무료 일사량 데이터를 조합해 서울 주요 건물의 지붕 태양광 설치 후보를 랭킹화하는 프로토타입입니다.

## 실행

```bash
npm run dev
```

브라우저에서 `http://localhost:5173`을 엽니다.

## 환경 변수

`.env` 파일에 다음 키를 사용합니다.

```bash
VWORLD_API_KEY=...
OPENAI_API_KEY=...
```

## 데이터 방식

- 지도: VWorld WMTS Base 타일
- 일사량: NASA POWER climatology `ALLSKY_SFC_SW_DWN` 무료 API 우선 사용
- 분석: OpenAI Responses API 사용, 실패 시 로컬 규칙 기반 분석으로 대체
- MVP 후보: 서울 주요 건물 샘플 좌표와 주소 기반

운영 단계에서는 VWorld 건물/주소 데이터 API 또는 공공 건축물대장 데이터를 붙여 후보 건물을 동적으로 확장하면 됩니다.
