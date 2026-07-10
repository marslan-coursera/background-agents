import type { NextRequest } from "next/server";
import { nextAuthHandler } from "@/lib/nextauth-handler";

export function createNextAuthRoute(nextauth: string[]) {
  const context = { params: Promise.resolve({ nextauth }) };

  return {
    GET(request: NextRequest) {
      return nextAuthHandler(request, context);
    },
    POST(request: NextRequest) {
      return nextAuthHandler(request, context);
    },
  };
}
