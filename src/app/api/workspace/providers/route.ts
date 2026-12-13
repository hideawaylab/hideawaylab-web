import { NextResponse } from "next/server";
import { getProviderStatuses } from "@/lib/ai-providers";

export async function GET() {
  return NextResponse.json({
    providers: getProviderStatuses(),
  });
}
