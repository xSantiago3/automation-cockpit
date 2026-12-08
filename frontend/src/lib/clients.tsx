import { createContext, useContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

const KEY = 'cockpit:clients';

interface Ctx {
  /** Clientes (company do ServiceNow) selecionados. Vazio = todos. */
  selected: string[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  /** Valor pronto para a query string (`A|B`), ou undefined para todos. */
  param: string | undefined;
}

const ClientsContext = createContext<Ctx | null>(null);

export function ClientsProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? '[]');
    } catch {
      return [];
    }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(selected));
  }, [selected]);
  return (
    <ClientsContext.Provider value={{ selected, setSelected, param: selected.length ? selected.join('|') : undefined }}>
      {children}
    </ClientsContext.Provider>
  );
}

export function useClients() {
  const c = useContext(ClientsContext);
  if (!c) throw new Error('useClients fora do ClientsProvider');
  return c;
}

export interface ClientOption {
  name: string;
  ids: string[];
  incidents: number;
}
