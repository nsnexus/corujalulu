import { redirect } from "next/navigation";
import Header from "@/components/Header";
import { isAdmin } from "@/lib/admin-auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Painel admin", robots: { index: false } };

export default async function AdminLoginPage() {
  if (await isAdmin()) redirect("/admin");
  return (
    <>
      <Header />
      <main className="grid min-h-[80vh] place-items-center bg-gradient-to-b from-magic-50 to-cream px-4">
        <div className="card w-full max-w-md space-y-5 p-8 text-center">
          <div className="text-6xl">🦉</div>
          <h1 className="font-display text-3xl font-extrabold">Painel Administrativo</h1>
          <LoginForm />
        </div>
      </main>
    </>
  );
}
