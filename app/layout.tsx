import type { Metadata } from 'next';
import '@fontsource-variable/inter';
import '@fontsource-variable/manrope';
import './globals.css';
import './stock.css';
import './erp.css';
import { BRAND } from '@/lib/model';

export const metadata: Metadata = {
  title: BRAND + ' | Gestão de farmácias',
  description: 'Painel de administração de empresas, filiais e acessos.',
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
