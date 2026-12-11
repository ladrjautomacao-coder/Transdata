import { describe, expect, it } from "vitest";
import { agruparEquipe, chavePessoa, mensagemErroEquipe, nomesDeEscolha, planoEquipe, type LinhaEquipe } from "@/lib/equipe";

const ORDEM = ["executivo_vendas", "gerente_projetos", "coordenador_implantacao", "implantador"];
const linha = (id: string, role: string, extra: Partial<LinhaEquipe> = {}): LinhaEquipe => ({
  id, full_name: "Carlos Eduardo", email: "cfernandes@itstransdata.com", role, active: true, ...extra,
});

describe("chavePessoa", () => {
  it("usa o e-mail, sem diferenciar maiúsculas nem espaços", () => {
    expect(chavePessoa({ full_name: "A", email: " CFernandes@ItsTransdata.com " })).toBe("email:cfernandes@itstransdata.com");
  });
  it("sem e-mail, usa o nome sem acentos nem espaços repetidos", () => {
    expect(chavePessoa({ full_name: "  João   da Silva ", email: null })).toBe("nome:joao da silva");
  });
});

describe("agruparEquipe", () => {
  it("junta as funções da mesma pessoa na ordem da configuração", () => {
    const pessoas = agruparEquipe([linha("1", "coordenador_implantacao"), linha("2", "gerente_projetos")], ORDEM);
    expect(pessoas).toHaveLength(1);
    expect(pessoas[0].funcoes).toEqual(["gerente_projetos", "coordenador_implantacao"]);
    expect(pessoas[0].linhas.map(l => l.id)).toEqual(["2", "1"]);
    expect(pessoas[0].email).toBe("cfernandes@itstransdata.com");
  });
  it("deixa de fora as linhas inativas e ordena por nome", () => {
    const pessoas = agruparEquipe([
      linha("1", "implantador", { full_name: "Bruna", email: "bruna@x.com" }),
      linha("2", "gerente_projetos", { active: false }),
      linha("3", "coordenador_implantacao"),
      linha("4", "analista", { full_name: "Ana", email: null }),
    ], ORDEM);
    expect(pessoas.map(p => p.nome)).toEqual(["Ana", "Bruna", "Carlos Eduardo"]);
    expect(pessoas[2].funcoes).toEqual(["coordenador_implantacao"]);
  });
  it("sem e-mail (quem não lê o e-mail), junta pelo nome", () => {
    const pessoas = agruparEquipe([linha("1", "coordenador_implantacao", { email: undefined }), linha("2", "gerente_projetos", { email: undefined })], ORDEM);
    expect(pessoas).toHaveLength(1);
    expect(pessoas[0].email).toBeNull();
  });
});

describe("planoEquipe", () => {
  it("dar outra função a quem já está na Equipe cria a linha dela", () => {
    const plano = planoEquipe({ ativas: [linha("1", "coordenador_implantacao")], inativas: [], funcoes: ["coordenador_implantacao", "gerente_projetos"] });
    expect(plano).toEqual({ manter: ["1"], reativar: [], criar: ["gerente_projetos"], desativar: [] });
  });
  it("uma função que a pessoa já teve volta pela linha antiga", () => {
    const plano = planoEquipe({
      ativas: [linha("1", "coordenador_implantacao")],
      inativas: [linha("9", "gerente_projetos", { active: false })],
      funcoes: ["gerente_projetos", "coordenador_implantacao"],
    });
    expect(plano).toEqual({ manter: ["1"], reativar: ["9"], criar: [], desativar: [] });
  });
  it("desmarcar uma função desativa só a linha dela", () => {
    const plano = planoEquipe({ ativas: [linha("1", "coordenador_implantacao"), linha("2", "gerente_projetos")], inativas: [], funcoes: ["gerente_projetos"] });
    expect(plano).toEqual({ manter: ["2"], reativar: [], criar: [], desativar: ["1"] });
  });
  it("pessoa nova: cria uma linha por função, sem repetir", () => {
    const plano = planoEquipe({ ativas: [], inativas: [], funcoes: ["implantador", "analista", "implantador"] });
    expect(plano).toEqual({ manter: [], reativar: [], criar: ["implantador", "analista"], desativar: [] });
  });
});

describe("mensagemErroEquipe", () => {
  it("traduz os índices de repetição e mantém os outros erros", () => {
    expect(mensagemErroEquipe('duplicate key value violates unique constraint "team_members_tenant_email_role_uniq"')).toBe("Essa pessoa já tem essa função na Equipe.");
    expect(mensagemErroEquipe('duplicate key "team_members_tenant_email_lower_uniq"')).toContain("migração team_members_email_por_funcao");
    expect(mensagemErroEquipe("permission denied")).toBe("permission denied");
  });
});

describe("nomesDeEscolha", () => {
  it("põe a função ao lado só quando o nome se repete", () => {
    const rotulo = (r: string) => ({ gerente_projetos: "Gerente de Projetos", coordenador_implantacao: "Coordenador de Implantação" }[r] ?? r);
    expect(nomesDeEscolha([
      { id: "1", full_name: "Carlos Eduardo", role: "coordenador_implantacao" },
      { id: "2", full_name: "Carlos Eduardo", role: "gerente_projetos" },
      { id: "3", full_name: "Bruna", role: "implantador" },
    ], rotulo)).toEqual([
      { id: "1", nome: "Carlos Eduardo · Coordenador de Implantação" },
      { id: "2", nome: "Carlos Eduardo · Gerente de Projetos" },
      { id: "3", nome: "Bruna" },
    ]);
  });
});
