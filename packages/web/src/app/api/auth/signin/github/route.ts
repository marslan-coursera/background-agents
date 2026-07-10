import { createNextAuthRoute } from "@/lib/nextauth-route";

export const { GET, POST } = createNextAuthRoute(["signin", "github"]);
