import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");
const env = loadEnv();
const port = Number(env.PORT || 5173);
const host = env.HOST || "127.0.0.1";

const seoulCandidates = [
  {
    id: "coex",
    name: "코엑스",
    type: "복합상업시설",
    address: "서울특별시 강남구 영동대로 513",
    lat: 37.5117,
    lon: 127.0592,
    roofAreaM2: 18500,
    roofFlatness: 0.92,
    shadeRisk: 0.22,
    obstructionRisk: 0.2
  },
  {
    id: "heliocity",
    name: "헬리오시티",
    type: "아파트 단지",
    address: "서울특별시 송파구 송파대로 345",
    lat: 37.4977,
    lon: 127.1071,
    roofAreaM2: 24800,
    roofFlatness: 0.74,
    shadeRisk: 0.18,
    obstructionRisk: 0.28
  },
  {
    id: "ddp",
    name: "동대문디자인플라자",
    type: "공공문화시설",
    address: "서울특별시 중구 을지로 281",
    lat: 37.5665,
    lon: 127.0094,
    roofAreaM2: 12200,
    roofFlatness: 0.5,
    shadeRisk: 0.26,
    obstructionRisk: 0.38
  },
  {
    id: "ifc",
    name: "IFC 서울",
    type: "업무시설",
    address: "서울특별시 영등포구 국제금융로 10",
    lat: 37.5252,
    lon: 126.9255,
    roofAreaM2: 7800,
    roofFlatness: 0.86,
    shadeRisk: 0.32,
    obstructionRisk: 0.22
  },
  {
    id: "lotte-world-tower",
    name: "롯데월드타워",
    type: "초고층 복합시설",
    address: "서울특별시 송파구 올림픽로 300",
    lat: 37.5125,
    lon: 127.1025,
    roofAreaM2: 5200,
    roofFlatness: 0.55,
    shadeRisk: 0.08,
    obstructionRisk: 0.45
  },
  {
    id: "seoul-station",
    name: "서울역",
    type: "교통시설",
    address: "서울특별시 용산구 한강대로 405",
    lat: 37.5547,
    lon: 126.9706,
    roofAreaM2: 9600,
    roofFlatness: 0.72,
    shadeRisk: 0.24,
    obstructionRisk: 0.34
  },
  {
    id: "mapo-raemian",
    name: "마포래미안푸르지오",
    type: "아파트 단지",
    address: "서울특별시 마포구 마포대로 195",
    lat: 37.5537,
    lon: 126.9535,
    roofAreaM2: 17600,
    roofFlatness: 0.78,
    shadeRisk: 0.2,
    obstructionRisk: 0.26
  },
  {
    id: "gocheok-sky-dome",
    name: "고척스카이돔",
    type: "체육시설",
    address: "서울특별시 구로구 경인로 430",
    lat: 37.4982,
    lon: 126.8671,
    roofAreaM2: 15200,
    roofFlatness: 0.48,
    shadeRisk: 0.12,
    obstructionRisk: 0.36
  },
  {
    id: "gangnam-finance-center",
    name: "강남파이낸스센터",
    type: "업무시설",
    address: "서울특별시 강남구 테헤란로 152",
    lat: 37.5001,
    lon: 127.0364,
    roofAreaM2: 4800,
    roofFlatness: 0.84,
    shadeRisk: 0.36,
    obstructionRisk: 0.24
  },
  {
    id: "jamsil-els",
    name: "잠실엘스",
    type: "아파트 단지",
    address: "서울특별시 송파구 올림픽로 99",
    lat: 37.5108,
    lon: 127.0817,
    roofAreaM2: 16800,
    roofFlatness: 0.77,
    shadeRisk: 0.19,
    obstructionRisk: 0.27
  }
];

const solarCache = new Map();

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === "/api/config") {
      return json(res, {
        hasOpenAiKey: Boolean(env.OPENAI_API_KEY),
        defaultCenter: { lat: 37.5665, lon: 126.978, zoom: 12 }
      });
    }

    if (url.pathname.startsWith("/api/vworld-tile/")) {
      return proxyVworldTile(url.pathname, res);
    }

    if (url.pathname === "/api/candidates") {
      const ranked = await rankCandidates(seoulCandidates);
      return json(res, { city: "서울특별시", updatedAt: new Date().toISOString(), candidates: ranked });
    }

    if (url.pathname === "/api/analyze" && req.method === "POST") {
      const body = await readJson(req);
      const candidate = seoulCandidates.find((item) => item.id === body.id);
      if (!candidate) return json(res, { error: "Candidate not found" }, 404);

      const [ranked] = await rankCandidates([candidate]);
      const analysis = await analyzeCandidate(ranked);
      return json(res, { analysis });
    }

    return serveStatic(url.pathname, res);
  } catch (error) {
    console.error(error);
    return json(res, { error: "Server error", detail: error.message }, 500);
  }
}).listen(port, host, () => {
  console.log(`Solar proposal app running at http://${host}:${port}`);
});

async function rankCandidates(candidates) {
  const ranked = await Promise.all(
    candidates.map(async (candidate) => {
      const solar = await getSolarResource(candidate.lat, candidate.lon);
      const areaScore = clamp(candidate.roofAreaM2 / 22000, 0.15, 1);
      const solarScore = clamp((solar.annualKwhM2Day - 3.1) / 1.1, 0.2, 1);
      const shadeScore = 1 - candidate.shadeRisk;
      const feasibilityScore = candidate.roofFlatness * (1 - candidate.obstructionRisk);
      const score = Math.round(
        100 * (solarScore * 0.4 + areaScore * 0.25 + shadeScore * 0.2 + feasibilityScore * 0.15)
      );
      const estimatedCapacityKw = Math.round(candidate.roofAreaM2 * 0.58 * 0.2);
      const estimatedAnnualMwh = Math.round(estimatedCapacityKw * solar.annualKwhM2Day * 365 * 0.78 / 1000);

      return {
        ...candidate,
        score,
        solar,
        estimatedCapacityKw,
        estimatedAnnualMwh,
        reasons: buildReasons(candidate, solar, score)
      };
    })
  );

  return ranked.sort((a, b) => b.score - a.score);
}

async function getSolarResource(lat, lon) {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (solarCache.has(key)) return solarCache.get(key);

  const url = new URL("https://power.larc.nasa.gov/api/temporal/climatology/point");
  url.searchParams.set("parameters", "ALLSKY_SFC_SW_DWN");
  url.searchParams.set("community", "RE");
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("format", "JSON");

  let result;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error(`NASA POWER ${response.status}`);
    const data = await response.json();
    const values = data?.properties?.parameter?.ALLSKY_SFC_SW_DWN || {};
    const annual = Number(values.ANN);
    result = {
      source: "NASA POWER climatology",
      annualKwhM2Day: Number.isFinite(annual) ? round(annual, 2) : estimateSolar(lat, lon),
      monthly: Object.fromEntries(
        Object.entries(values)
          .filter(([month]) => month !== "ANN")
          .map(([month, value]) => [month, round(Number(value), 2)])
      )
    };
  } catch {
    result = {
      source: "서울 위도 기반 로컬 추정",
      annualKwhM2Day: estimateSolar(lat, lon),
      monthly: {}
    };
  }

  solarCache.set(key, result);
  return result;
}

async function analyzeCandidate(candidate) {
  const fallback = localAnalysis(candidate);
  if (!env.OPENAI_API_KEY) return fallback;

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: env.OPENAI_MODEL || "gpt-4o-mini",
        input: [
          {
            role: "system",
            content:
              "너는 대한민국 태양광 입지 분석가다. 지붕 설치 가능성만 판단하고, 과장 없이 짧고 실무적인 한국어 JSON을 작성한다."
          },
          {
            role: "user",
            content: JSON.stringify({
              request: "건물 지붕 태양광 설치 유효성 분석",
              candidate
            })
          }
        ],
        text: {
          format: {
            type: "json_schema",
            name: "solar_rooftop_analysis",
            schema: {
              type: "object",
              additionalProperties: false,
              properties: {
                verdict: { type: "string" },
                summary: { type: "string" },
                strengths: { type: "array", items: { type: "string" } },
                risks: { type: "array", items: { type: "string" } },
                nextChecks: { type: "array", items: { type: "string" } }
              },
              required: ["verdict", "summary", "strengths", "risks", "nextChecks"]
            }
          }
        }
      })
    });

    if (!response.ok) throw new Error(`OpenAI ${response.status}`);
    const data = await response.json();
    const text = data.output_text || data.output?.flatMap((item) => item.content || []).find((item) => item.text)?.text;
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function proxyVworldTile(pathname, res) {
  const match = pathname.match(/^\/api\/vworld-tile\/(\d+)\/(\d+)\/(\d+)\.png$/);
  if (!match) return json(res, { error: "Invalid tile path" }, 400);
  if (!env.VWORLD_API_KEY) return json(res, { error: "VWORLD_API_KEY is missing" }, 500);

  const [, z, y, x] = match;
  const tile = `https://api.vworld.kr/req/wmts/1.0.0/${env.VWORLD_API_KEY}/Base/${z}/${y}/${x}.png`;
  const response = await fetch(tile);
  if (!response.ok) return json(res, { error: "VWorld tile error" }, response.status);

  res.writeHead(200, {
    "Content-Type": "image/png",
    "Cache-Control": "public, max-age=86400"
  });
  res.end(Buffer.from(await response.arrayBuffer()));
}

function localAnalysis(candidate) {
  const verdict = candidate.score >= 78 ? "우선 검토" : candidate.score >= 68 ? "조건부 검토" : "보류";
  return {
    verdict,
    summary: `${candidate.name}은 ${candidate.solar.annualKwhM2Day} kWh/m2/day 수준의 일사량과 약 ${candidate.roofAreaM2.toLocaleString()}m2 지붕 후보 면적을 가진다. 현재 데이터 기준 점수는 ${candidate.score}점이다.`,
    strengths: candidate.reasons.slice(0, 3),
    risks: [
      candidate.obstructionRisk > 0.32 ? "옥상 설비나 비정형 지붕으로 실제 유효 면적이 줄 수 있다." : "옥상 설비 배치 확인이 필요하다.",
      candidate.shadeRisk > 0.3 ? "주변 고층 건물에 의한 시간대별 음영 검토가 필요하다." : "계절별 저고도 태양 경로에서 음영 검토가 필요하다."
    ],
    nextChecks: ["VWorld 항공영상으로 옥상 장애물 확인", "구조 안전성 및 방수층 상태 조사", "한전 계통연계 가능 용량 확인"]
  };
}

function buildReasons(candidate, solar, score) {
  const reasons = [];
  if (solar.annualKwhM2Day >= 3.8) reasons.push("서울 평균 대비 양호한 연평균 일사량");
  if (candidate.roofAreaM2 >= 15000) reasons.push("대규모 지붕 면적으로 설비 집적 효과 기대");
  if (candidate.roofFlatness >= 0.75) reasons.push("평탄 지붕 비율이 높아 패널 배치 효율이 좋음");
  if (candidate.shadeRisk <= 0.22) reasons.push("주변 음영 위험이 낮은 편");
  if (score < 70) reasons.push("설치 전 옥상 장애물과 유효 면적 검증 필요");
  return reasons;
}

function estimateSolar(lat, lon) {
  const seoulBase = 3.82;
  const latitudePenalty = Math.abs(lat - 37.56) * 0.04;
  const westBonus = lon < 126.95 ? 0.04 : 0;
  return round(seoulBase - latitudePenalty + westBonus, 2);
}

function loadEnv() {
  const path = join(root, ".env");
  const fileEnv = existsSync(path)
    ? Object.fromEntries(
        readFileSync(path, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const index = line.indexOf("=");
        const key = line.slice(0, index).trim();
        const value = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
        return [key, value];
      })
      )
    : {};
  return { ...fileEnv, ...process.env };
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function serveStatic(pathname, res) {
  const cleanPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = normalize(join(publicDir, cleanPath));
  if (!filePath.startsWith(publicDir)) return json(res, { error: "Forbidden" }, 403);

  try {
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": mimeType(filePath) });
    res.end(data);
  } catch {
    const data = await readFile(join(publicDir, "index.html"));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(data);
  }
}

function json(res, data, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function mimeType(path) {
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8"
  }[extname(path)] || "text/plain; charset=utf-8";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 2) {
  return Number(value.toFixed(digits));
}
