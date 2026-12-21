import { NextRequest, NextResponse } from "next/server";
import { normalizeLanguage } from "@/lib/i18n";
import { authenticateRequest } from "@/lib/request-auth";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await authenticateRequest(req);
  if (!user) {
    return NextResponse.json(
      { error: "UNAUTHORIZED", message: "Please sign in to use voice ordering." },
      { status: 401 }
    );
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) {
    return NextResponse.json(
      {
        error: "GROQ_KEY_MISSING",
        message: "GROQ_API_KEY is not configured for server-side Whisper transcription.",
      },
      { status: 503 }
    );
  }

  try {
    const form = await req.formData();
    const audio = form.get("audio");
    const lang = normalizeLanguage(String(form.get("language") || "en"));

    if (!(audio instanceof File) || audio.size === 0) {
      return NextResponse.json(
        { error: "NO_AUDIO", message: "No audio recording received." },
        { status: 400 }
      );
    }

    const upstreamForm = new FormData();
    upstreamForm.append("file", audio, audio.name || "voice.webm");
    upstreamForm.append("model", "whisper-large-v3-turbo");
    upstreamForm.append("language", lang);
    upstreamForm.append("response_format", "json");

    const resp = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${groqKey}`,
      },
      body: upstreamForm,
      signal: AbortSignal.timeout(20000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return NextResponse.json(
        {
          error: "TRANSCRIBE_FAILED",
          message: `Whisper transcription failed (${resp.status}): ${errText.slice(0, 160)}`,
        },
        { status: 502 }
      );
    }

    const data = (await resp.json()) as { text?: string };
    return NextResponse.json({
      text: (data.text || "").trim(),
      language: lang,
      model: "whisper-large-v3-turbo",
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "TRANSCRIBE_ERROR",
        message: err instanceof Error ? err.message : "Voice transcription failed.",
      },
      { status: 500 }
    );
  }
}
