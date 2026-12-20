import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/db';
import { requireAdmin } from '@/lib/adminGuard';
import { uploadExpenseAttachment } from '@/lib/storage';
import { getRateForCurrency } from '@/lib/cnb';
import { CURRENCIES, parseMoneyToMinor } from '@/lib/doklady';
import { resolveProject } from '@/lib/projectOptions';
import { odpovedChyby, odpovedChybyS } from '@/lib/chybyApi';

// Zalozeni prijateho dokladu (zadani 6. 9. 2026). Posila se jako FormData,
// protoze u dokladu byva priloha - PDF nebo foto uctenky.
export const dynamic = 'force-dynamic';

const schema = z.object({
  number: z.string().trim().max(60).optional(),
  supplierCompanyId: z.string().trim().optional(),
  supplierName: z.string().trim().max(200).optional(),
  categoryId: z.string().trim().optional(),
  caflouProjectId: z.string().trim().optional(),
  issuerCompanyId: z.string().trim().optional(),
  currency: z.enum(CURRENCIES),
  description: z.string().trim().max(300).optional(),
  amount: z.string().trim(),
  vatRate: z.coerce.number().int().min(0).max(100),
  issueDate: z.string().trim().min(8),
  dueDate: z.string().trim().optional(),
  paid: z.enum(['true', 'false']).optional(),
  // Zpusob uhrady (zadani 10. 9. 2026). Starsi doklady ho nemaji, proto
  // nepovinny - v databazi je vychozi hodnota "prevodem".
  paymentMethod: z.enum(['CARD', 'CASH', 'TRANSFER']).optional(),
  note: z.string().trim().max(2000).optional(),
});

function readForm(formData: FormData) {
  const get = (key: string) => {
    const value = formData.get(key);
    return typeof value === 'string' ? value : undefined;
  };
  return {
    number: get('number'),
    supplierCompanyId: get('supplierCompanyId'),
    supplierName: get('supplierName'),
    categoryId: get('categoryId'),
    caflouProjectId: get('caflouProjectId'),
    issuerCompanyId: get('issuerCompanyId'),
    currency: get('currency'),
    description: get('description'),
    amount: get('amount'),
    vatRate: get('vatRate'),
    issueDate: get('issueDate'),
    dueDate: get('dueDate'),
    paid: get('paid'),
    paymentMethod: get('paymentMethod'),
    note: get('note'),
  };
}

function toDate(value?: string): Date | null {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireAdmin();
    if (!session) return odpovedChyby('chybaApi.bezOpravneni', 403);

    const formData = await req.formData();
    const parsed = schema.safeParse(readForm(formData));
    if (!parsed.success) {
      // Vlastní věta ze `zod` schématu je česky a klíč nemá (schválně, stejně
      // jako v dávkách 7s-7ag); klíč dostává jen záložní „Neplatná data.".
      const vlastni = parsed.error.issues[0]?.message;
      if (vlastni) return NextResponse.json({ error: vlastni }, { status: 400 });
      return odpovedChyby('chybaApi.neplatnaData', 400);
    }
    const d = parsed.data;

    // Dodavatel uz u vydaje povinny neni (zadani 8. 9. 2026: "je to zbytecny
    // udaj") - u starsich dokladu zustava vyplneny a porad se zobrazuje.

    const issueDate = toDate(d.issueDate);
    if (!issueDate) return odpovedChyby('chybaApi.neplatneDatumDokladu', 400);

    const amountExVatMinor = parseMoneyToMinor(d.amount);
    if (amountExVatMinor <= 0) {
      return odpovedChyby('chybaApi.chybiCastkaBezDph', 400);
    }

    // Priloha - nepovinna. Kdyz se nevejde, radeji to rekneme rovnou, nez aby
    // se doklad ulozil bez ni a nikdo si toho nevsiml.
    let attachmentUrl: string | null = null;
    let attachmentName: string | null = null;
    const file = formData.get('attachment');
    if (file instanceof File && file.size > 0) {
      const result = await uploadExpenseAttachment(file);
      if (result && 'error' in result) {
        return NextResponse.json({ error: result.error }, { status: 400 });
      }
      if (result) {
        attachmentUrl = result.url;
        attachmentName = result.name;
      }
    }

    // Dalsi prilohy (21. 9. 2026) - vse, co clovek vybral krome prvniho
    // souboru. Nahraji se predem, aby chyba zastavila ulozeni celeho dokladu.
    const dalsi: { url: string; nazev: string }[] = [];
    for (const soubor of formData.getAll('dalsi')) {
      if (!(soubor instanceof File) || soubor.size === 0) continue;
      const r = await uploadExpenseAttachment(soubor);
      if (r && 'error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
      if (r) dalsi.push({ url: r.url, nazev: r.name });
    }

    // Kurz CNB ke dni dokladu.
    const rate = await getRateForCurrency(d.currency, issueDate);

    // Vazba na projekt (zadani 8. 9. 2026) - nazev se dohleda v Caflou a ulozi
    // se i textove, aby doklad zustal citelny.
    const projekt = await resolveProject(d.caflouProjectId);

    const expense = await prisma.expense.create({
      data: {
        number: d.number || null,
        supplierCompanyId: d.supplierCompanyId || null,
        supplierName: d.supplierName || null,
        categoryId: d.categoryId || null,
        caflouProjectId: projekt.caflouProjectId,
        projectName: projekt.projectName,
        issuerCompanyId: d.issuerCompanyId || null,
        currency: d.currency,
        exchangeRate: rate?.rate ?? 1,
        exchangeRateDate: rate ? issueDate : null,
        description: d.description || null,
        amountExVatMinor,
        vatRate: d.vatRate,
        issueDate,
        dueDate: toDate(d.dueDate),
        paid: d.paid === 'true',
        paidAt: d.paid === 'true' ? new Date() : null,
        paymentMethod: d.paymentMethod ?? 'TRANSFER',
        attachmentUrl,
        attachmentName,
        note: d.note || null,
        ...(dalsi.length > 0 ? { prilohy: { create: dalsi } } : {}),
      },
    });

    return NextResponse.json(expense, { status: 201 });
  } catch (err) {
    console.error('POST /api/admin/expenses selhalo:', err);
    const message = err instanceof Error ? err.message : 'Neznámá chyba.';
    return odpovedChybyS('chybaApi.ulozeniNezdariloS', { zprava: message }, 500);
  }
}
