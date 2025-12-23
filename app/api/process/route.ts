import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const runtime = "nodejs";

const systemPrompt = `Actúa como un experto contable y especialista en extracción de datos (OCR).
Tu tarea es analizar el documento PDF adjunto (Factura, Orden de Pago o Orden de Compra) y extraer la información con precisión absoluta.

REGLAS CRÍTICAS:
1. Formato de Salida: Devuelve ÚNICAMENTE un objeto JSON válido.
2. CUIT/Tax ID: Extrae el número completo. Si tiene guiones, mantén el formato (ej. 30-12345678-9).
3. Fechas: Normaliza todas las fechas al formato YYYY-MM-DD.
4. Números: Los montos deben ser valores numéricos (no strings). Usa punto para decimales.
5. Items: Si el documento tiene una tabla, extrae cada fila. Si no hay cantidad, asume 1.
6. Moneda: Identifica si es ARS, USD, EUR, etc. Usa el símbolo o código ISO.
7. Si un dato no existe, devuelve null, no inventes información.

Estructura requerida:
{
  "tipo_documento": "Factura",
  "fecha": "YYYY-MM-DD",
  "proveedor": "Nombre Legal",
  "cuit": "XX-XXXXXXXX-X",
  "numero_factura": "000X-XXXXXXXX",
  "moneda": "ARS",
  "monto_total": 0.00,
  "items_detalle": [
    { "descripcion": "...", "cantidad": 0, "precio_unitario": 0, "subtotal": 0 }
  ]
}`;

function getText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((p: any) => (typeof p?.text === "string" ? p.text : "")).join("").trim();
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Falta GOOGLE_API_KEY en .env.local" },
      { status: 500 }
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return NextResponse.json({ error: "No se subió ningún archivo" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const base64Data = Buffer.from(arrayBuffer).toString("base64");

    // Modelo válido (estable) según docs actuales:
    const endpoint =
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            { text: systemPrompt },
            {
              inline_data: {
                mime_type: file.type || "application/pdf",
                data: base64Data,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        response_mime_type: "application/json",
      },
    };

    const aiResponse = await fetch(`${endpoint}?key=${apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!aiResponse.ok) {
      const errBody = await aiResponse.text();
      console.error("Error de Gemini:", aiResponse.status, errBody);
      return NextResponse.json(
        { error: "Gemini devolvió un error", status: aiResponse.status, raw: errBody },
        { status: aiResponse.status }
      );
    }

    const data = await aiResponse.json();
    const text = getText(data);

    if (!text) {
      return NextResponse.json({ error: "La IA no devolvió contenido", raw: data }, { status: 502 });
    }

    try {
      const parsed = JSON.parse(text);
      return NextResponse.json({ data: parsed });
    } catch {
      return NextResponse.json(
        { error: "La IA no devolvió un JSON válido", raw: text },
        { status: 502 }
      );
    }
  } catch (error: any) {
    console.error("Error detallado:", error);
    return NextResponse.json(
      { error: "Error al procesar el documento", details: error?.message || String(error) },
      { status: 500 }
    );
  }
}
