import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/** Mantém a sessão do Supabase atualizada nas áreas logadas. */
export async function middleware(request: NextRequest) {
  // Links antigos do painel (/entrar?next=/admin) vão para o login por senha.
  if (request.nextUrl.pathname === "/entrar" && request.nextUrl.searchParams.get("next")?.startsWith("/admin")) {
    return NextResponse.redirect(new URL("/admin/entrar", request.url));
  }
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );
  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/minha-estante/:path*", "/entrar"],
};
