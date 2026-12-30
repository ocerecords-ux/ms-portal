import Link from 'next/link';
import { notFound } from 'next/navigation';
import { prisma } from '@/lib/db';
import { IssuerForm } from './IssuerForm';
import { BankAccounts } from './BankAccounts';
import { PodpisFirmy } from './PodpisFirmy';
import { ibanZTuzemskehoUctu } from '@/lib/pdf/qrPlatba';
import { nactiJazyk } from '@/lib/jazykServer';
import { prelozit } from '@/lib/jazyk';

// Detail vlastni fakturacni firmy - udaje, ciselne rady a bankovni ucty.
export const dynamic = 'force-dynamic';

export default async function IssuerDetailPage({ params }: { params: { id: string } }) {
  const jazyk = nactiJazyk();
  const issuer = await prisma.issuerCompany.findUnique({
    where: { id: params.id },
    include: { bankAccounts: { orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] } },
  });
  if (!issuer) notFound();

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <Link href="/admin/doklady/moje-firmy" className="text-muted text-sm font-heading no-underline">
        {prelozit(jazyk, 'mojeFirmy.zpetNaFirmy')}
      </Link>

      <IssuerForm
        issuer={{
          id: issuer.id,
          name: issuer.name,
          ic: issuer.ic,
          dic: issuer.dic,
          danoveCislo: issuer.danoveCislo,
          vatPayer: issuer.vatPayer,
          addressStreet: issuer.addressStreet,
          addressCity: issuer.addressCity,
          addressZip: issuer.addressZip,
          addressCountry: issuer.addressCountry,
          email: issuer.email,
          phone: issuer.phone,
          invoiceNumberFormat: issuer.invoiceNumberFormat,
          invoiceNextNumber: issuer.invoiceNextNumber,
          offerNumberFormat: issuer.offerNumberFormat,
          offerNextNumber: issuer.offerNextNumber,
          contractNumberFormat: issuer.contractNumberFormat,
          contractNextNumber: issuer.contractNextNumber,
          defaultCurrency: issuer.defaultCurrency,
          defaultJazyk: issuer.defaultJazyk,
          isDefault: issuer.isDefault,
          active: issuer.active,
        }}
      />

      <PodpisFirmy issuerId={issuer.id} podpis={issuer.podpis} />

      <BankAccounts
        issuerId={issuer.id}
        accounts={issuer.bankAccounts.map((a) => ({
          id: a.id,
          label: a.label,
          accountNumber: a.accountNumber,
          iban: a.iban,
          swift: a.swift,
          bankName: a.bankName,
          currency: a.currency,
          isDefault: a.isDefault,
          // QR platba potrebuje IBAN. Kdyz u uctu neni, dopocita se z cisla
          // uctu a kodu banky - a u uctu je videt, jestli to vyslo (zadani
          // 13. 9. 2026: „QR kod tam neni"). Bez teto hlasky neni z ceho
          // poznat, ze na fakture QR chybi kvuli chybejicimu kodu banky.
          qrIban: a.iban?.trim() || ibanZTuzemskehoUctu(a.accountNumber ?? '', a.bankName),
        }))}
      />
    </div>
  );
}
