interface Env {
  GEMINI_API_KEY?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const apiKey = context.env.GEMINI_API_KEY;
  if (!apiKey) {
    return Response.json({ enabled: false });
  }

  try {
    const body = (await context.request.json()) as {
      imageDataUrl?: string;
      localHour?: number;
    };
    const dataUrl = body.imageDataUrl ?? '';
    const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      return Response.json({ enabled: false }, { status: 400 });
    }

    const mimeType = match[1];
    const base64Data = match[2];
    const hour = body.localHour ?? 23;

    const prompt = `此刻是当地时间 ${hour} 点。请观察这张照片，判断它最适合的环境气候（embers/rain/snow/dust）、空间密闭度（cabin/indoor/street/transit），并写一段不超过45字的极克制中文深夜电台独白（像1970年代老收音机里缓缓飘出的独白，不要AI助手口吻，不要标点堆砌）。仅返回 JSON：{"climate":"...","enclosure":"...","monologue":"..."}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        }),
      }
    );

    if (!res.ok) {
      return Response.json({ enabled: false });
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return Response.json({ enabled: false });
    }

    const parsed = JSON.parse(rawText) as {
      climate?: string;
      enclosure?: string;
      monologue?: string;
    };

    return Response.json({
      enabled: true,
      climate: parsed.climate,
      enclosure: parsed.enclosure,
      monologue: parsed.monologue,
    });
  } catch {
    return Response.json({ enabled: false });
  }
};
