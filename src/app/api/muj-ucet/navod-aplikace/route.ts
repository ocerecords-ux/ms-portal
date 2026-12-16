import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/db';

/**
 * ODKLEPNUTÍ NABÍDKY „DEJTE SI PORTÁL NA PLOCHU" (zadání 16. 12. 2026).
 *
 * Proužek s postupem se ukazuje po přihlášení na telefonu, dokud ho člověk
 * neodklepne - viz components/NabidkaAplikace.tsx. Tahle routa zapíše, že
 * se tak stalo, a nic jiného neumí.
 *
 * Zapisuje se DEN, ne true/false: při příštím větším zásahu do aplikace se
 * dá nabídnout znovu a zároveň je vidět, kolik lidí se k tomu dostalo.
 *
 * Když zápis selže, proužek se příště ukáže znovu - a to je menší zlo než
 * proužek, který nejde zavřít. Proto se tu nic nehlídá a chyba se vrací
 * tiše.
 */
export const dynamic = 'force-dynamic';

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ ok: true, ulozeno: false });

  const ulozeno = await prisma.user
    .update({
      where: { id: session.user.id },
      data: { navodAplikaceOdkliknut: new Date() },
      select: { id: true },
    })
    .then(() => true)
    .catch(() => false);

  return NextResponse.json({ ok: true, ulozeno });
}
