/* 강의계획서 사진으로 책 찾기 — Gemini 호출 프록시 (Vercel 서버리스 함수)
   API 키는 Vercel 환경변수 GEMINI_API_KEY 에만 두고, 브라우저/저장소에 노출하지 않는다.
   요청: POST { image: "<base64 jpeg>" }  응답: { courses: [{ course, bookTitle, book, author, publisher }] } */
const MODELS = ["gemini-3.5-flash-lite", "gemini-3-flash-preview"];
const PROMPT = [
  "이 이미지는 한국 대학교의 수강 과목 목록, 시간표, 또는 강의계획서 캡처입니다.",
  "핵심은 과목명만이 아니라 그 강의에서 쓰는 교재를 정확히 연결하는 것입니다. 강의명과 책 제목은 서로 다른 경우가 많으니 절대 강의명을 교재명으로 복사하지 마세요.",
  "이미지에서 대학 강의 과목명을 모두 추출하세요. 강의계획서라면 '교재', '주교재', '교과서', '참고도서', 'Textbook', '교재 및 참고문헌' 같은 항목을 특히 꼼꼼히 읽으세요.",
  "각 과목마다 교재명(bookTitle), 저자(author), 출판사(publisher)가 보이면 반드시 함께 적으세요. 판수·개정판 표기가 교재명에 붙어 있으면 교재명에 포함해도 됩니다.",
  "교재 정보가 안 보이면 bookTitle/author/publisher는 빈 문자열로 두세요. 추측해서 지어내지 마세요.",
  "한 과목에 교재가 여러 권이면 가장 먼저 적힌 주교재를 bookTitle에 적으세요.",
  "교수 이름은 author에 넣지 마세요(교재 저자만). 강의실, 시간, 학점, 과목 코드는 넣지 마세요. 같은 과목은 한 번만 넣으세요.",
  "과목명이 하나도 없으면 빈 배열을 반환하세요.",
  '반드시 JSON 배열만 반환하세요. 형식: [{"course":"과목명","bookTitle":"교재명","author":"저자","publisher":"출판사"}]',
].join("\n");

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "method" }); return; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(500).json({ error: "no-key" }); return; }
  const image = req.body && req.body.image;
  if (!image || typeof image !== "string" || image.length > 6000000) {
    res.status(400).json({ error: "bad-image" }); return;
  }
  const body = JSON.stringify({
    contents: [{ parts: [
      { text: PROMPT },
      { inlineData: { mimeType: "image/jpeg", data: image } },
    ] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  });
  let lastStatus = 0;
  for (const model of MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body }
      );
      lastStatus = r.status;
      if (!r.ok) continue;
      const json = await r.json();
      const text = ((json.candidates || [])[0]?.content?.parts || []).map((p) => p.text || "").join("");
      const parsed = JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim());
      const arr = Array.isArray(parsed) ? parsed : (parsed.courses || []);
      const seen = new Set();
      const courses = arr.map((x) => {
        const course = String(x.course || x.name || "").trim();
        let bookTitle = String(x.bookTitle || x.book || x.textbook || x.title || "").trim();
        /* 강의명을 교재명으로 복사한 경우는 교재 정보가 없는 것으로 본다 */
        if (bookTitle.replace(/\s/g, "") === course.replace(/\s/g, "")) bookTitle = "";
        return {
          course,
          bookTitle,
          book: bookTitle, /* 구버전 클라이언트 호환 */
          author: String(x.author || "").trim(),
          publisher: String(x.publisher || "").trim(),
        };
      }).filter((x) => x.course && !seen.has(x.course.replace(/\s/g, "")) && seen.add(x.course.replace(/\s/g, "")));
      res.status(200).json({ courses });
      return;
    } catch (e) { /* 다음 모델로 */ }
  }
  res.status(502).json({ error: "gemini-failed", status: lastStatus });
};
