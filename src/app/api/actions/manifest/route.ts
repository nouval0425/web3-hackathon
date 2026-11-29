import { actionHeaders } from "@/lib/server/actions";

const manifest = {
  rules: [
    { pathPattern: "/api/actions/approve/**", apiPath: "/api/actions/approve/**" },
    { pathPattern: "/api/actions/confirm/**", apiPath: "/api/actions/confirm/**" },
    { pathPattern: "/api/actions/unfreeze/**", apiPath: "/api/actions/unfreeze/**" },
  ],
};

export function GET() {
  return Response.json(manifest, { headers: actionHeaders });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: actionHeaders });
}
