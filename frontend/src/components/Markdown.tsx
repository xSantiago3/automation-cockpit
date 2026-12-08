import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Markdown das respostas do agente (tabelas GFM), com estilo do tema. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed [&_a]:text-brand-600 [&_a]:underline dark:[&_a]:text-brand-300 [&_code]:rounded [&_code]:bg-soft [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_blockquote]:border-l-4 [&_blockquote]:border-warn/50 [&_blockquote]:pl-3 [&_blockquote]:text-muted">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-soft text-left text-muted">{children}</thead>,
          th: ({ children }) => <th className="whitespace-nowrap px-3 py-2 font-medium">{children}</th>,
          td: ({ children }) => <td className="border-t border-line px-3 py-2 align-top">{children}</td>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
