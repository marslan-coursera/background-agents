import { createNextAuthRoute } from "@/lib/nextauth-route";

export const { GET, POST } = createNextAuthRoute(["callback", "github"]);
