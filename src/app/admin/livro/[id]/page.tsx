import { notFound, redirect } from "next/navigation";
import Header from "@/components/Header";
import { isAdmin } from "@/lib/admin-auth";
import { fetchBook, fetchPages } from "@/lib/books";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/format";
import AdminBookEditor from "./AdminBookEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editar livro — Admin", robots: { index: false } };

export default async function AdminLivroPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) redirect("/admin/entrar");
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const db = supabaseAdmin();
  const [book, pages] = await Promise.all([fetchBook(db, id), fetchPages(db, id)]);
  if (!book) notFound();

  return (
    <>
      <Header />
      <main className="mx-auto max-w-6xl px-4 py-10">
        <AdminBookEditor
          initialBook={{
            id: book.id,
            status: book.status,
            buyerName: book.buyer_name,
            buyerEmail: book.buyer_email,
            buyerWhatsapp: book.buyer_whatsapp,
            planId: book.plan_id,
            priceCents: book.price_cents,
            childName: book.child?.name ?? "",
            title: book.title ?? "",
            synopsis: book.synopsis ?? "",
            dedication: book.dedication ?? "",
            characterSheet: book.character_sheet ?? "",
            coverPrompt: book.cover_prompt ?? "",
            coverUrl: book.cover_url,
            error: book.error,
            pages: pages.map((p) => ({
              id: p.id,
              pageNumber: p.page_number,
              text: p.text,
              scene: p.scene,
              imageUrl: p.image_url,
              status: p.status,
            })),
          }}
        />
      </main>
    </>
  );
}
