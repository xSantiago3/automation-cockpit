import { Construction } from 'lucide-react';
import { Card } from '../components/ui';
import type { PageRoute } from '../routes';

export function PlaceholderPage({ page }: { page: PageRoute }) {
  return (
    <Card className="flex flex-col items-center gap-3 p-12 text-center">
      <Construction className="text-brand-500" size={40} />
      <h2 className="text-lg font-semibold">{page.title}</h2>
      <p className="max-w-md text-sm text-muted">{page.disabled ?? 'Tela em construção. Ela será entregue nas próximas etapas, já integrada às APIs reais.'}</p>
    </Card>
  );
}
