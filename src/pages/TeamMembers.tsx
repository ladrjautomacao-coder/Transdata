import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useSettings } from "@/contexts/SettingsContext";
import { agruparEquipe, chavePessoa, mensagemErroEquipe, planoEquipe, type LinhaEquipe, type PessoaEquipe } from "@/lib/equipe";

// Uma pessoa pode ter mais de uma função (ex.: Coordenador de Implantação e Gerente de Projetos):
// cada função é uma linha de team_members com o mesmo e-mail, e a tela mostra uma linha por pessoa.
export default function TeamMembers() {
  const { toast } = useToast();
  const { settings } = useSettings();
  const roleLabels = Object.fromEntries(settings.teamRoles.map(r => [r.value, r.label]));
  const ordemFuncoes = useMemo(() => settings.teamRoles.map(r => r.value), [settings.teamRoles]);
  // excluir só desativa: quem saiu continua no banco, e a linha volta se a pessoa retornar na mesma função
  const [linhas, setLinhas] = useState<LinhaEquipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [funcoes, setFuncoes] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  // pessoa em edição (null: adicionando); sem o e-mail carregado (quem não é admin), a edição não mexe nele
  const [editando, setEditando] = useState<PessoaEquipe | null>(null);
  const [comEmail, setComEmail] = useState(false);

  const pessoas = useMemo(() => agruparEquipe(linhas, ordemFuncoes), [linhas, ordemFuncoes]);

  const load = async () => {
    setLoading(true);
    // Admins fetch full team incl. email via SECURITY DEFINER RPC (email column is
    // no longer readable by non-admins directly). Non-admins fall back to public columns.
    const { data: adminData, error: adminErr } = await supabase.rpc("admin_get_team_emails");
    if (!adminErr && adminData) {
      setLinhas(adminData as LinhaEquipe[]);
      setComEmail(true);
    } else {
      const { data } = await supabase.from("team_members").select("id, full_name, role, active").eq("active", true).order("full_name");
      setLinhas((data as LinhaEquipe[]) || []);
      setComEmail(false);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const abrirNovo = () => {
    setEditando(null); setName(""); setEmail(""); setFuncoes([]); setOpen(true);
  };
  const abrirEdicao = (p: PessoaEquipe) => {
    setEditando(p); setName(p.nome); setEmail(p.email ?? ""); setFuncoes(p.funcoes); setOpen(true);
  };
  const alternarFuncao = (funcao: string, marcada: boolean) =>
    setFuncoes(atual => marcada ? [...new Set([...atual, funcao])] : atual.filter(f => f !== funcao));

  // Funções da configuração e, na edição, alguma que a pessoa tenha e já saiu da lista (para não sumir sem aviso)
  const opcoesFuncao = [
    ...settings.teamRoles,
    ...(editando?.funcoes ?? []).filter(f => !roleLabels[f]).map(f => ({ value: f, label: f })),
  ];

  const handleSave = async () => {
    const nome = name.trim();
    if (!nome) { toast({ title: "Informe o nome", variant: "destructive" }); return; }
    if (funcoes.length === 0) { toast({ title: "Marque ao menos uma função", variant: "destructive" }); return; }
    const mail = email.trim();
    // e-mail gravado: o informado (admin ou pessoa nova); na edição sem o e-mail carregado, fica o que está
    const mexeNoEmail = !editando || comEmail;
    const emailDaPessoa = mexeNoEmail ? (mail || null) : editando?.email ?? null;
    const chave = chavePessoa({ full_name: nome, email: emailDaPessoa });

    const outra = pessoas.find(p => p.chave === chave && p.chave !== editando?.chave);
    if (outra) {
      toast({
        title: "Essa pessoa já está na Equipe",
        description: emailDaPessoa
          ? `O e-mail ${emailDaPessoa} já é de ${outra.nome}. Use Editar nessa pessoa para dar outra função.`
          : `Já existe ${outra.nome} na Equipe. Use Editar nessa pessoa para dar outra função.`,
        variant: "destructive",
      });
      return;
    }

    setSubmitting(true);
    const inativas = linhas.filter(l => !l.active && chavePessoa(l) === chave);
    const plano = planoEquipe({ ativas: editando?.linhas ?? [], inativas, funcoes });
    const campos = { full_name: nome, ...(mexeNoEmail ? { email: emailDaPessoa } : {}) };
    const tabela = () => supabase.from("team_members");

    let erro: string | null = null;
    const passo = async (feito: PromiseLike<{ error: { message: string } | null }>) => {
      if (erro) return;
      const { error } = await feito;
      if (error) erro = mensagemErroEquipe(error.message);
    };
    for (const id of plano.desativar) await passo(tabela().update({ active: false }).eq("id", id));
    if (plano.manter.length) await passo(tabela().update(campos).in("id", plano.manter));
    for (const id of plano.reativar) await passo(tabela().update({ ...campos, active: true }).eq("id", id));
    if (plano.criar.length) await passo(tabela().insert(plano.criar.map(role => ({ full_name: nome, email: emailDaPessoa, role }))));

    if (erro) {
      toast({ title: "Erro", description: erro, variant: "destructive" });
    } else {
      const voltou = !editando && plano.reativar.length > 0 && plano.criar.length === 0;
      toast({ title: editando ? "Membro atualizado!" : voltou ? "Membro reativado!" : "Membro adicionado!" });
      setName(""); setEmail(""); setFuncoes([]); setEditando(null); setOpen(false);
    }
    setSubmitting(false);
    load();
  };

  const handleDeactivate = async (p: PessoaEquipe) => {
    const { error } = await supabase.from("team_members").update({ active: false }).in("id", p.linhas.map(l => l.id));
    if (error) toast({ title: "Erro", description: error.message, variant: "destructive" });
    else toast({ title: "Membro desativado" });
    load();
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Equipe</h1>
        <Button onClick={abrirNovo}><Plus className="mr-2 h-4 w-4" /> Novo Membro</Button>
        <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) setEditando(null); }}>
          <DialogContent>
            <DialogHeader><DialogTitle>{editando ? "Editar Membro" : "Adicionar Membro"}</DialogTitle></DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2"><Label htmlFor="eq-nome">Nome Completo *</Label><Input id="eq-nome" value={name} onChange={e => setName(e.target.value)} maxLength={100} /></div>
              {(!editando || comEmail) && (
                <div className="space-y-2"><Label htmlFor="eq-email">Email</Label><Input id="eq-email" type="email" value={email} onChange={e => setEmail(e.target.value)} maxLength={255} /></div>
              )}
              <div className="space-y-2">
                <Label id="eq-funcoes">Funções *</Label>
                <div role="group" aria-labelledby="eq-funcoes" className="grid gap-2.5 rounded-lg border border-border/70 p-3 sm:grid-cols-2">
                  {opcoesFuncao.map(r => (
                    <label key={r.value} className="flex cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={funcoes.includes(r.value)} onCheckedChange={c => alternarFuncao(r.value, c === true)} />
                      {r.label}
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">Marque todas as funções da pessoa. Ela aparece na lista de cada uma, como a de Gerente de Projetos no cadastro do projeto.</p>
              </div>
              {editando && <p className="text-[11px] text-muted-foreground">Tirar uma função não muda os projetos que já estão com essa pessoa.</p>}
              <Button onClick={handleSave} disabled={submitting} className="w-full">{submitting ? "Salvando..." : editando ? "Salvar" : "Adicionar"}</Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="flex justify-center py-12"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" /></div>
      ) : pessoas.length === 0 ? (
        <EmptyState type="team" title="Nenhum membro cadastrado" description="Adicione membros da equipe para começar a gerenciar seus projetos." />
      ) : (
        <div className="rounded-lg border overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Funções</TableHead>
                <TableHead className="w-20"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pessoas.map(p => (
                <TableRow key={p.chave}>
                  <TableCell className="font-medium">{p.nome}</TableCell>
                  <TableCell>{p.email || "—"}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {p.funcoes.map(f => <Badge key={f} variant="secondary">{roleLabels[f] || f}</Badge>)}
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => abrirEdicao(p)} aria-label={`Editar ${p.nome}`} title="Editar"><Pencil className="h-4 w-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDeactivate(p)} aria-label={`Excluir ${p.nome}`} title="Excluir"><Trash2 className="h-4 w-4 text-destructive" /></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
