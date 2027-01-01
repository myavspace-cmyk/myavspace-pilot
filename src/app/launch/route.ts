import { NextResponse } from "next/server";

// The proxy sends signed-out visitors to /login and checks signed-in accounts.
export function GET(request: Request) {
  const home = new URL("/", request.url);
  home.searchParams.set("app_launch", "1");
  return NextResponse.redirect(home);
}
