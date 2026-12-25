// Older open tabs may still show the image generator.
export async function POST() {
  return Response.json({ error: "AI image generation is temporarily disabled." }, { status: 403 });
}
