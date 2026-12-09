import { useState, type ReactNode } from "react";
import {
  CalendarCheck, CalendarClock, Check, CheckCircle2, Circle, ExternalLink, FileText, KeyRound, Laptop, Lock, Mail, MapPin, Paperclip, Plane, ScanLine, Video, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { agora, dataBr, dataHoraBr, quando, type GerProject, type SituacaoAtividade } from "@/lib/gerenciamento";
import {
  MODALIDADES_PE, MODULO_02, ONFLY_URL, bloqueio02, diasAtePe, moeda, prazoPe, situacao02, valorBr,
  type AtividadeId02, type ModalidadePe, type Modulo02Estado,
} from "@/lib/modulo02";
import {
  assuntoCustos, emailHtmlCustos, emailTextoCustos, linhasVisita,
} from "@/lib/visitaPeEmail";
import { cartoesDoTermo, qtdTermo } from "@/lib/termoCartoes";
import type { Comprovante } from "@/lib/comprovantesFinanceiro";
import { CartoesTermo } from "./CartoesTermo";
import { ComprovantesFinanceiroDialog } from "./ComprovantesFinanceiroDialog";
import { Etapa, Lembrete, Registro, Rodape } from "./Etapa";
import { TermoCartoesDialog } from "./TermoCartoesDialog";
import { VisitaPeEmailDialog } from "./VisitaPeEmailDialog";

const p2 = (n: number) => String(n).padStart(2, "0");
/** Hoje em AAAA-MM-DD (data local). */
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

/** Valor em reais digitado como o GP escreve ("1.250,00"). */
function CampoValor({ id, label, value, onChange, className = "" }: { id: string; label: string; value: string; onChange: (v: string) => void; className?: string }) {
  const invalido = value.trim() !== "" && valorBr(value) === null;
  return (
    <div className={className}>
      <Label className="text-xs" htmlFor={id}>{label}</Label>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">R$</span>
        <Input id={id} inputMode="decimal" placeholder="0,00" className={`h-9 pl-9 tabular-nums ${invalido ? "border-destructive" : ""}`}
          value={value} onChange={ev => onChange(ev.target.value.replace(/[^\d.,]/g, ""))} />
      </div>
      {invalido && <p className="mt-1 text-[11px] text-destructive">Use só números, ex.: 1.250,00</p>}
    </div>
  );
}

/** A reunião de PE agendada (ou o aviso de que falta agendar), no medidor e no destaque do módulo. */
export function ReuniaoPe({ reuniaoPe, modalidade = "", sobreMarca = false }: { reuniaoPe: string | null; modalidade?: ModalidadePe | ""; sobreMarca?: boolean }) {
  const dias = reuniaoPe ? diasAtePe(reuniaoPe) : null;
  const cor = sobreMarca ? "bg-primary-foreground/15" : reuniaoPe ? "bg-primary/10 text-primary" : "bg-amber-500/15 text-amber-800 dark:text-amber-200";
  const Icone = !reuniaoPe ? CalendarClock : modalidade === "remota" ? Video : modalidade === "presencial" ? MapPin : CalendarClock;
  return (
    <p className={`inline-flex flex-wrap items-center gap-x-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium ${cor}`}>
      <Icone className="h-4 w-4 shrink-0" aria-hidden />
      {reuniaoPe
        ? <>Reunião de PE{modalidade && ` ${modalidade}`}: <b>{dataHoraBr(reuniaoPe)}</b>{dias !== null && <span>· {prazoPe(dias)}</span>}</>
        : "Reunião de PE ainda não agendada"}
    </p>
  );
}

/** O local digitado; na remota, um link vira "link da reunião" clicável. */
function LocalOuLink({ texto }: { texto: string }) {
  const t = texto.trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return <>{t}</>;
  return <a href={t} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">link da reunião</a>;
}

/** Presencial ou remota: dois botões do mesmo tamanho dos campos ao lado. */
function EscolhaModalidade({ value, onChange }: { value: ModalidadePe | ""; onChange: (m: ModalidadePe) => void }) {
  const icones = { presencial: MapPin, remota: Video };
  return (
    <div role="radiogroup" aria-labelledby="pe-modalidade" className="mt-1.5 flex gap-1.5">
      {MODALIDADES_PE.map(m => {
        const Icone = icones[m.id];
        const on = value === m.id;
        return (
          <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(m.id)}
            className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-none ${on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background hover:bg-muted"}`}>
            <Icone className="h-4 w-4" aria-hidden />{m.nome}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Módulo 02 · Preparação da visita de PE: do contato com o cliente até o material da gravação
 * dos cartões pronto para a viagem. O estado vem de quem chama, que o grava no banco.
 */
export function Modulo02({ project, estado, onChange, userName, emailCliente }: {
  project: GerProject;
  estado: Modulo02Estado;
  onChange: (update: (e: Modulo02Estado) => Modulo02Estado) => void;
  userName: string;
  /** E-mail do cliente já usado no módulo 01 (cobertura das operadoras): sugestão para os custos. */
  emailCliente?: string;
}) {
  const [emailCustos, setEmailCustos] = useState(false);
  const [emailFinanceiro, setEmailFinanceiro] = useState(false);
  // as imagens dos comprovantes ficam só na sessão (vão no PDF que o GP anexa no e-mail)
  const [comprovantes, setComprovantes] = useState<Comprovante[]>([]);
  const [termoAberto, setTermoAberto] = useState(false);
  const set = <K extends keyof Modulo02Estado>(k: K, patch: Partial<Modulo02Estado[K]>) =>
    onChange(e => ({ ...e, [k]: { ...e[k], ...patch } }));
  const verEmail = (abrir: () => void) => <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={abrir}>Ver e-mail</button>;

  const contato = () => {
    const c = estado.contato;
    if (c.registradoEm) {
      const dias = diasAtePe(c.reuniaoPe);
      return (
        <Registro texto="Reunião de PE agendada para " rotulo="Alterar" onDesfazer={() => set("contato", { registradoEm: null })}>
          <b>{dataHoraBr(c.reuniaoPe)}</b>{dias !== null && <> ({prazoPe(dias)})</>}
          {c.modalidade && <> · <b>{c.modalidade}</b></>}
          {c.local.trim() && <> · <LocalOuLink texto={c.local} /></>}{c.com.trim() && <> · combinado com {c.com.trim()}</>} · registrado por {c.por || userName}
        </Registro>
      );
    }
    const remota = c.modalidade === "remota";
    const falta = [!c.reuniaoPe && "data e hora da reunião de PE", !c.modalidade && "se a reunião é presencial ou remota"].filter((x): x is string => !!x);
    const salvar = () => set("contato", { com: c.com.trim(), local: c.local.trim(), registradoEm: agora(), por: userName });
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_230px] lg:grid-cols-[minmax(0,1fr)_230px_auto]">
          <div>
            <Label className="text-xs" htmlFor="pe-com">Contato no cliente</Label>
            <Input id="pe-com" className="mt-1.5 h-9" placeholder="Com quem você falou" value={c.com} onChange={ev => set("contato", { com: ev.target.value })} />
            <p className="mt-1 text-[11px] text-muted-foreground">{remota ? "Quem participa da reunião pelo cliente." : "Quem vai receber a equipe na reunião."}</p>
          </div>
          <div>
            <Label className="text-xs" htmlFor="pe-data">Data e hora da reunião de PE *</Label>
            <Input id="pe-data" type="datetime-local" className="mt-1.5 h-9" value={c.reuniaoPe} onChange={ev => set("contato", { reuniaoPe: ev.target.value })} />
          </div>
          <div>
            <Label className="text-xs" id="pe-modalidade">A reunião será *</Label>
            <EscolhaModalidade value={c.modalidade} onChange={m => set("contato", { modalidade: m })} />
          </div>
        </div>
        <div>
          <Label className="text-xs" htmlFor="pe-local">{remota ? "Link ou plataforma da reunião (opcional)" : "Local da reunião (opcional)"}</Label>
          <Input id="pe-local" className="mt-1.5 h-9" placeholder={remota ? "Ex.: Teams, Google Meet ou o link do convite" : "Ex.: sede do cliente, garagem central"}
            value={c.local} onChange={ev => set("contato", { local: ev.target.value })} />
        </div>
        <Rodape falta={falta} dica="Depois de se apresentar e combinar a data com o cliente, salve o agendamento.">
          <Button className="h-9" disabled={falta.length > 0} onClick={salvar}><CalendarCheck className="mr-1.5 h-4 w-4" />Salvar agendamento</Button>
        </Rodape>
      </div>
    );
  };

  const custos = () => {
    const c = estado.custos;
    if (c.registradoEm) {
      const aprovado = !!estado.aprovacao.registradoEm;
      return (
        <div className="space-y-2">
          <Registro texto={`Custos levantados na Onfly em ${quando(c.registradoEm)} por ${c.por || userName}`}
            onDesfazer={aprovado ? undefined : () => set("custos", { registradoEm: null })} />
          {aprovado && <p className="text-[12px] text-muted-foreground">Aprovados pelo cliente. Para desfazer, desfaça a aprovação primeiro.</p>}
        </div>
      );
    }
    return (
      <div className="space-y-3">
        <Lembrete icone={<Plane className="h-4 w-4" />}>
          <b>Simule na Onfly</b> o deslocamento (aéreo, rodoviário ou carro) e a hospedagem da viagem para a reunião de PE.
          Guarde a simulação: ela vai anexada no e-mail de aprovação ao cliente, na próxima atividade.
        </Lembrete>
        <div className="flex flex-wrap items-center gap-2">
          <Button className="h-9" asChild><a href={ONFLY_URL} target="_blank" rel="noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" />Abrir a Onfly</a></Button>
          <Button variant="outline" className="h-9" onClick={() => set("custos", { registradoEm: agora(), por: userName })}><Check className="mr-1.5 h-4 w-4" />Marcar como feito</Button>
        </div>
      </div>
    );
  };

  const aprovacao = () => {
    const a = estado.aprovacao;
    if (a.registradoEm) {
      return (
        <Registro texto={`Custos aprovados por ${a.aprovadoPor || "—"} em ${dataBr(a.aprovadoEm)}`} onDesfazer={() => set("aprovacao", { registradoEm: null })}>
          {a.enviadoEm && <> · {verEmail(() => setEmailCustos(true))}</>}
        </Registro>
      );
    }
    const data = a.aprovadoEm || hoje();
    const quem = a.aprovadoPor.trim();
    const registrar = () => set("aprovacao", { aprovadoPor: quem, aprovadoEm: data, registradoEm: agora() });
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button className="h-9" onClick={() => { if (!a.para && emailCliente) set("aprovacao", { para: emailCliente }); setEmailCustos(true); }}>
            <Mail className="mr-1.5 h-4 w-4" />Montar e-mail ao cliente
          </Button>
          {a.enviadoEm
            ? <span className="text-[12px] text-amber-800 dark:text-amber-200">E-mail enviado em {quando(a.enviadoEm)} · aguardando a aprovação do cliente</span>
            : <span className="text-[12px] text-muted-foreground">Anexe a simulação da Onfly · copie e cole no Outlook</span>}
        </div>
        <div className="rounded-lg border border-border/60 p-3">
          <p className="text-xs font-semibold">Aprovação do cliente</p>
          <p className="text-[12px] text-muted-foreground">Registre quando o cliente aprovar os custos (por e-mail, telefone ou WhatsApp).</p>
          <div className="mt-2.5 flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-56">
              <Label className="text-xs" htmlFor="pe-aprov-quem">Aprovado por *</Label>
              <Input id="pe-aprov-quem" className="mt-1.5 h-9" placeholder="Nome de quem aprovou" value={a.aprovadoPor} onChange={ev => set("aprovacao", { aprovadoPor: ev.target.value })} />
            </div>
            <div className="w-full sm:w-44">
              <Label className="text-xs" htmlFor="pe-aprov-data">Data da aprovação</Label>
              <Input id="pe-aprov-data" type="date" className="mt-1.5 h-9" value={data} onChange={ev => set("aprovacao", { aprovadoEm: ev.target.value })} />
            </div>
            <Button className="h-9" disabled={!quem} onClick={registrar}><Check className="mr-1.5 h-4 w-4" />Registrar aprovação</Button>
          </div>
        </div>
      </div>
    );
  };

  const reservas = () => {
    const r = estado.reservas;
    if (r.registradoEm) {
      const det = [r.deslocamento.trim() && `deslocamento: ${r.deslocamento.trim()}`, r.hospedagem.trim() && `hospedagem: ${r.hospedagem.trim()}`].filter(Boolean).join(" · ");
      return <Registro texto={`Reservas feitas em ${quando(r.registradoEm)} por ${r.por || userName}${det ? ` · ${det}` : ""}`} onDesfazer={() => set("reservas", { registradoEm: null })} />;
    }
    return (
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Label className="text-xs" htmlFor="pe-res-desl">Deslocamento: localizador ou empresa (opcional)</Label>
          <Input id="pe-res-desl" className="mt-1.5 h-9" placeholder="Ex.: LATAM · localizador XKQ7PL" value={r.deslocamento} onChange={ev => set("reservas", { deslocamento: ev.target.value })} />
        </div>
        <div className="min-w-0 flex-1 basis-56">
          <Label className="text-xs" htmlFor="pe-res-hosp">Hospedagem: hotel (opcional)</Label>
          <Input id="pe-res-hosp" className="mt-1.5 h-9" placeholder="Ex.: Hotel Central · reserva 88213" value={r.hospedagem} onChange={ev => set("reservas", { hospedagem: ev.target.value })} />
        </div>
        <Button className="h-9" onClick={() => set("reservas", { registradoEm: agora(), por: userName })}><Check className="mr-1.5 h-4 w-4" />Marcar como feito</Button>
      </div>
    );
  };

  const financeiro = () => {
    const f = estado.financeiro;
    // copiar o e-mail (ou avisar que enviou por fora) conclui; copiar de novo mantém a 1ª data
    const concluir = () => onChange(e => ({ ...e, financeiro: { ...e.financeiro, enviadoEm: e.financeiro.enviadoEm ?? agora(), por: e.financeiro.por || userName } }));
    const n = f.comprovantes.length;
    return f.enviadoEm ? (
      <Registro texto={`Comprovantes enviados ao Financeiro em ${quando(f.enviadoEm)} por ${f.por || userName}${n ? ` · ${n} ${n === 1 ? "comprovante" : "comprovantes"}` : ""} · `}
        onDesfazer={() => set("financeiro", { enviadoEm: null })}>
        {verEmail(() => setEmailFinanceiro(true))}
      </Registro>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <Button className="h-9" onClick={() => setEmailFinanceiro(true)}><Paperclip className="mr-1.5 h-4 w-4" />Anexar comprovantes e montar e-mail</Button>
        {comprovantes.length > 0
          ? <span className="text-[12px] text-amber-800 dark:text-amber-200">{comprovantes.length} {comprovantes.length === 1 ? "comprovante anexado" : "comprovantes anexados"} · falta enviar</span>
          : <>
              <Button variant="outline" className="h-9" onClick={concluir}><Check className="mr-1.5 h-4 w-4" />Marcar como feito</Button>
              <span className="text-[12px] text-muted-foreground">se os comprovantes foram enviados por fora do portal</span>
            </>}
      </div>
    );
  };

  const adiantamento = (sit: SituacaoAtividade) => {
    const a = estado.adiantamento;
    const desfazer = () => set("adiantamento", { necessario: null, registradoEm: null });
    if (sit === "feito" && a.registradoEm) {
      return (
        <Registro texto={`Adiantamento${valorBr(a.valor) ? ` de ${moeda(valorBr(a.valor)!)}` : ""} solicitado na Onfly em ${quando(a.registradoEm)} por ${a.por || userName}`} onDesfazer={desfazer} />
      );
    }
    if (sit === "naoaplica" && a.registradoEm) {
      return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
          <span className="min-w-0 flex-1">Sem adiantamento: marcado como não necessário em {quando(a.registradoEm)} por {a.por || userName}.</span>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={desfazer}>Desfazer</Button>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-end gap-2">
        <CampoValor id="pe-adiant" label="Valor solicitado (opcional)" className="w-full sm:w-48" value={a.valor} onChange={v => set("adiantamento", { valor: v })} />
        <Button className="h-9" onClick={() => set("adiantamento", { necessario: true, registradoEm: agora(), por: userName })}><Wallet className="mr-1.5 h-4 w-4" />Solicitei na Onfly</Button>
        <Button variant="outline" className="h-9" onClick={() => set("adiantamento", { necessario: false, registradoEm: agora(), por: userName })}>Não é necessário</Button>
      </div>
    );
  };

  /** Lembrete com um botão de conferido (leitoras). */
  const conferido = (k: "leitoras", icone: ReactNode, lembrete: ReactNode, botao: string, feito: string) => {
    const r = estado[k];
    if (r.registradoEm) return <Registro texto={`${feito} · conferido em ${quando(r.registradoEm)} por ${r.por || userName}`} onDesfazer={() => set(k, { registradoEm: null })} />;
    return (
      <div className="space-y-3">
        <Lembrete icone={icone}>{lembrete}</Lembrete>
        <Button className="h-9" onClick={() => set(k, { registradoEm: agora(), por: userName })}><Check className="mr-1.5 h-4 w-4" />{botao}</Button>
      </div>
    );
  };

  const cartoes = () => {
    const c = estado.cartoes;
    // "01 Chave · 05 Senha · 40 Acesso · 01 MK TRANSPORT"
    const resumo = cartoesDoTermo(project, c).filter(x => x.quantidade > 0).map(x => `${qtdTermo(x.quantidade)} ${x.tipo.trim() || "outro"}`).join(" · ");
    if (c.registradoEm) {
      return (
        <Registro texto={`Cartões separados em ${quando(c.registradoEm)} por ${c.por || userName} · `} onDesfazer={() => set("cartoes", { registradoEm: null })}>
          <b>{resumo}</b>
        </Registro>
      );
    }
    return (
      <div className="space-y-3">
        <Lembrete icone={<KeyRound className="h-4 w-4" />}>
          <b>Não esqueça os cartões-chave e as respectivas senhas</b> para a reunião de PE. As senhas não são registradas no portal. Os cartões abaixo vão no Termo de Recebimento.
        </Lembrete>
        <CartoesTermo project={project} cartoes={c} onChange={patch => set("cartoes", patch)} />
        <Button className="h-9" onClick={() => set("cartoes", { registradoEm: agora(), por: userName })}><Check className="mr-1.5 h-4 w-4" />Cartões e senhas separados</Button>
      </div>
    );
  };

  const termo = () => {
    const t = estado.termo;
    const verTermo = <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={() => setTermoAberto(true)}>Ver termo</button>;
    if (t.registradoEm) {
      return <Registro texto={`Termo de Recebimento dos Cartões gerado em ${quando(t.registradoEm)} por ${t.por || userName} · `} onDesfazer={() => set("termo", { registradoEm: null })}>{verTermo}</Registro>;
    }
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button className="h-9" onClick={() => setTermoAberto(true)}><FileText className="mr-1.5 h-4 w-4" />Gerar Termo em PDF</Button>
        <Button className="h-9" onClick={() => set("termo", { registradoEm: agora(), por: userName })}><Check className="mr-1.5 h-4 w-4" />Marcar como feito</Button>
        <span className="text-[12px] text-muted-foreground">se o termo foi gerado por fora do portal</span>
      </div>
    );
  };

  const software = () => {
    const s = estado.software;
    const itens = [
      { k: "saminit" as const, nome: "SAMINIT" },
      { k: "sasm" as const, nome: "SASM CHAVE" },
    ];
    const ok = itens.filter(i => s[i.k]).length;
    return (
      <div className="space-y-2">
        <ul className="divide-y overflow-hidden rounded-lg border border-border/60">
          {itens.map(i => {
            const em = s[i.k];
            return (
              <li key={i.k} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 pl-3 pr-2.5 transition-colors ${em ? "bg-emerald-500/[0.08] shadow-[inset_3px_0_0_0_rgb(16_185_129)]" : ""}`}>
                {em ? <CheckCircle2 className="h-[18px] w-[18px] shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden /> : <Circle className="h-[18px] w-[18px] shrink-0 text-muted-foreground/50" aria-hidden />}
                <span className={`min-w-0 flex-1 text-sm font-medium ${em ? "text-emerald-900 dark:text-emerald-100" : ""}`}>
                  <b>{i.nome}</b> instalado e funcionando no notebook
                  {em && <span className="block text-[11.5px] font-normal text-muted-foreground">Conferido em {quando(em)}</span>}
                </span>
                <Button type="button" size="sm" aria-pressed={!!em} aria-label={`${i.nome}: ${em ? "desfazer ok" : "marcar como ok"}`}
                  title={em ? "Clique para desfazer" : "Marcar como ok"}
                  onClick={() => set("software", { [i.k]: em ? null : agora(), por: userName })}
                  className={`h-7 w-[60px] px-0 text-xs ${em ? "bg-emerald-600 text-white hover:bg-emerald-700" : "border border-border bg-background text-foreground hover:border-emerald-500 hover:bg-emerald-500/10"}`}>
                  <Check className="mr-1 h-3.5 w-3.5" />OK
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <Laptop className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {ok === itens.length ? "Notebook pronto para a gravação dos cartões." : "Abra cada software no notebook, com a leitora conectada, antes de viajar."}
        </p>
      </div>
    );
  };

  const corpo = (id: AtividadeId02, sit: SituacaoAtividade): ReactNode => {
    if (sit === "bloqueado") {
      return <p className="flex items-start gap-2 text-[13px] text-muted-foreground"><Lock className="mt-0.5 h-4 w-4 shrink-0" />{bloqueio02(id, estado)?.texto}</p>;
    }
    switch (id) {
      case "contato": return contato();
      case "custos": return custos();
      case "aprovacao": return aprovacao();
      case "reservas": return reservas();
      case "financeiro": return financeiro();
      case "adiantamento": return adiantamento(sit);
      case "cartoes": return cartoes();
      case "termo": return termo();
      case "leitoras":
        return conferido("leitoras", <ScanLine className="h-4 w-4" />,
          <><b>Leve as duas leitoras inteligentes</b> para a gravação dos cartões.</>,
          "As duas leitoras estão separadas", "Duas leitoras inteligentes separadas para a viagem");
      case "software": return software();
    }
  };

  const pillDe = (id: AtividadeId02, sit: SituacaoAtividade) =>
    sit === "bloqueado" ? bloqueio02(id, estado)?.pill : sit === "aguardando" ? "Aguardando o cliente" : undefined;

  const para = (k: "aprovacao" | "financeiro") => (v: string) => set(k, { para: v });

  return (
    <>
      <ol className="space-y-3.5">
        {MODULO_02.atividades.map((a, i) => {
          const sit = situacao02(a.id, estado);
          return <Etapa key={a.id} n={i + 1} a={a} sit={sit} pill={pillDe(a.id, sit)} last={i === MODULO_02.atividades.length - 1}>{corpo(a.id, sit)}</Etapa>;
        })}
      </ol>
      <VisitaPeEmailDialog open={emailCustos} onOpenChange={setEmailCustos}
        icone={<Plane className="h-5 w-5 text-primary" />} titulo="E-mail ao cliente: custos da visita de PE"
        descricao="Envie ao cliente os custos estimados de deslocamento e hospedagem, simulados na Onfly, e peça a aprovação. Confira a prévia e abra no Outlook já com destinatário e assunto."
        paraLabel="E-mail do cliente" paraPlaceholder="contato@cliente.com.br" para={estado.aprovacao.para} onPara={para("aprovacao")}
        linhas={linhasVisita(project, estado)}
        assunto={assuntoCustos(project)} html={emailHtmlCustos(project, estado, userName)} texto={emailTextoCustos(project, estado, userName)}
        anexos="Anexe a simulação dos custos feita na Onfly (PDF ou print) no Outlook antes de enviar."
        onCopiado={() => onChange(e => ({ ...e, aprovacao: { ...e.aprovacao, enviadoEm: e.aprovacao.enviadoEm ?? agora() } }))} />
      {/* copiar o e-mail registra o envio e os comprovantes que foram nele; copiar de novo mantém a 1ª data */}
      <ComprovantesFinanceiroDialog open={emailFinanceiro} onOpenChange={setEmailFinanceiro} project={project} estado={estado} userName={userName}
        comprovantes={comprovantes} onComprovantes={setComprovantes} onPara={para("financeiro")}
        onEnviado={resumo => onChange(e => ({
          ...e,
          financeiro: { ...e.financeiro, enviadoEm: e.financeiro.enviadoEm ?? agora(), por: e.financeiro.por || userName, comprovantes: resumo.length ? resumo : e.financeiro.comprovantes },
        }))} />
      {/* baixar o PDF registra o termo; baixar de novo mantém a 1ª data */}
      <TermoCartoesDialog open={termoAberto} onOpenChange={setTermoAberto} project={project} estado={estado}
        onCartoes={patch => set("cartoes", patch)} onTermo={patch => set("termo", patch)}
        onBaixado={() => onChange(e => ({ ...e, termo: { ...e.termo, registradoEm: e.termo.registradoEm ?? agora(), por: e.termo.por || userName } }))} />
    </>
  );
}
