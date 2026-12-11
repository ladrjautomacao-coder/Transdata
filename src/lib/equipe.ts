// Equipe com mais de uma função por pessoa. No banco, cada função é uma linha de team_members com o
// mesmo e-mail (o índice único é empresa + e-mail + função: migração team_members_email_por_funcao).
// As listas de cada função (ex.: Gerente de Projetos no cadastro do projeto) continuam lendo as
// linhas daquela função; aqui as linhas viram pessoas na tela de Equipe, e salvar uma pessoa vira
// as gravações de cada linha.

export interface LinhaEquipe {
  id: string;
  full_name: string;
  email?: string | null;
  role: string;
  active: boolean;
}

export interface PessoaEquipe {
  chave: string;
  nome: string;
  email: string | null;
  /** Linhas ativas da pessoa, uma por função, na ordem das funções da configuração. */
  linhas: LinhaEquipe[];
  funcoes: string[];
}

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

/** Mesma pessoa = mesmo e-mail; sem e-mail (ou sem permissão para ler o e-mail), mesmo nome. */
export function chavePessoa(l: { full_name: string; email?: string | null }): string {
  const email = l.email?.trim().toLowerCase();
  return email ? `email:${email}` : `nome:${normalizar(l.full_name)}`;
}

/** Junta as linhas ativas por pessoa, em ordem de nome; as funções seguem a ordem da configuração. */
export function agruparEquipe(linhas: LinhaEquipe[], ordemFuncoes: string[]): PessoaEquipe[] {
  const posicao = (role: string) => {
    const i = ordemFuncoes.indexOf(role);
    return i < 0 ? ordemFuncoes.length : i;
  };
  const porPessoa = new Map<string, LinhaEquipe[]>();
  for (const l of linhas) {
    if (!l.active) continue;
    const chave = chavePessoa(l);
    porPessoa.set(chave, [...(porPessoa.get(chave) ?? []), l]);
  }
  return [...porPessoa.entries()]
    .map(([chave, ls]) => {
      const ordenadas = [...ls].sort((a, b) => posicao(a.role) - posicao(b.role) || a.role.localeCompare(b.role));
      return {
        chave,
        nome: ordenadas[0].full_name,
        email: ordenadas.find(l => l.email?.trim())?.email?.trim() ?? null,
        linhas: ordenadas,
        funcoes: [...new Set(ordenadas.map(l => l.role))],
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

export interface PlanoEquipe {
  /** Linhas que continuam (recebem o nome e o e-mail informados). */
  manter: string[];
  /** Linhas desativadas da mesma pessoa que voltam, cada uma com a sua função. */
  reativar: string[];
  /** Funções sem linha nenhuma da pessoa: viram linhas novas. */
  criar: string[];
  /** Funções desmarcadas: as linhas saem da Equipe (ficam inativas, como no "Excluir"). */
  desativar: string[];
}

/**
 * O que gravar ao salvar uma pessoa com as funções marcadas. Excluir só desativa, então a linha
 * de uma função que a pessoa já teve é reaproveitada antes de criar outra.
 */
export function planoEquipe(args: { ativas: LinhaEquipe[]; inativas: LinhaEquipe[]; funcoes: string[] }): PlanoEquipe {
  const escolhidas = [...new Set(args.funcoes)];
  const manter = args.ativas.filter(l => escolhidas.includes(l.role));
  const desativar = args.ativas.filter(l => !escolhidas.includes(l.role)).map(l => l.id);
  const reativar: string[] = [];
  const criar: string[] = [];
  for (const funcao of escolhidas) {
    if (manter.some(l => l.role === funcao)) continue;
    const antiga = args.inativas.find(l => l.role === funcao && !reativar.includes(l.id));
    if (antiga) reativar.push(antiga.id);
    else criar.push(funcao);
  }
  return { manter: manter.map(l => l.id), reativar, criar, desativar };
}

/** Mensagem amigável para os erros de repetição da Equipe; os demais seguem como vieram do banco. */
export function mensagemErroEquipe(mensagem: string): string {
  if (mensagem.includes("team_members_tenant_email_role_uniq")) return "Essa pessoa já tem essa função na Equipe.";
  if (mensagem.includes("team_members_tenant_email_lower_uniq")) {
    return "O banco ainda aceita uma função só por e-mail. Falta aplicar no Supabase a migração team_members_email_por_funcao.";
  }
  return mensagem;
}

/**
 * Nomes para listas de escolha com a Equipe inteira: quando o mesmo nome aparece mais de uma vez
 * (a pessoa tem mais de uma função), a função vai ao lado para diferenciar.
 */
export function nomesDeEscolha<T extends { id: string; full_name: string; role?: string | null }>(
  membros: T[],
  rotuloFuncao: (role: string) => string,
): { id: string; nome: string }[] {
  const vezes = new Map<string, number>();
  for (const m of membros) vezes.set(normalizar(m.full_name), (vezes.get(normalizar(m.full_name)) ?? 0) + 1);
  return membros.map(m => ({
    id: m.id,
    nome: (vezes.get(normalizar(m.full_name)) ?? 0) > 1 && m.role ? `${m.full_name} · ${rotuloFuncao(m.role)}` : m.full_name,
  }));
}
