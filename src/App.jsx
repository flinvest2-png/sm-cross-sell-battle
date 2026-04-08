import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@supabase/supabase-js";

const TEAMS = [
  { id: 1, name: "Malte", members: "Filipe - Luiz" },
  { id: 2, name: "Lúpulo", members: "Rui - André" },
  { id: 3, name: "Levedura", members: "Pedro - Raquel" },
  { id: 4, name: "Água", members: "Vânia - David" },
  { id: 5, name: "Mestre Cervejeiro", members: "Márcio - Fernando" },
  { id: 6, name: "Summer", members: "Vitor - Francisco" },
];

const ACTIONS = [
  {
    id: "A",
    title: "Opção A",
    subtitle: "Compra 2 e oferece 1",
    desc: "Na compra de 2 caixas San Miguel Fresca 0.33L x 24 unid, oferta de 1 caixa San Miguel 0.33L x 24 unid.",
    image: null,
  },
  {
    id: "B",
    title: "Opção B",
    subtitle: "Compra 1 cx San Miguel 0,0% + 1 cx San Miguel Fresca",
    desc: "Oferta de 1 caixa San Miguel Especial 0.25L x 24 unid.",
    image: null,
  },
];

const TEAM_KEY = "sm-cross-sell-battle-team-v1";
const SUPABASE_URL = "https://eshfawkrxgjaabmvjnxu.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzaGZhd2tyeGdqYWFibXZqbnh1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2NDE4NDYsImV4cCI6MjA5MTIxNzg0Nn0.PgexD51CvxYG_VhYwFgwymr4ZOb4SfBX4-JE5d3BQKc";
const TABLE_NAME = "sm_cross_sell_records";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const initialGarrafaForm = { cliente: "", acao: "A", quantidade: "" };
const initialBarrilForm = { cliente: "", desconto: "", barrisPrevistos: "" };

function formatDateTime(value) {
  return new Date(value).toLocaleString("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildCsv(records) {
  if (!records || records.length === 0) return null;
  const headers = ["DataHora","Equipa","Elementos","TipoRegisto","Cliente","AcaoGarrafa","QuantidadeGarrafa","DescontoBarril","BarrisPrevistos"];
  const rows = records.map((record) => [
    record.createdAt, record.teamName, record.teamMembers, record.type, record.cliente,
    record.acao || "", record.quantidade || "", record.desconto || "", record.barrisPrevistos || "",
  ]);
  return [headers, ...rows]
    .map((row) => row.map((cell) => `"${String(cell ?? "").replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

function exportToCsv(records) {
  const csv = buildCsv(records);
  if (!csv) return { ok: false, message: "Ainda não existem registos para exportar." };
  try {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `SM_Cross_Sell_Battle_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return { ok: true, message: "Ficheiro Excel/CSV exportado com sucesso." };
  } catch {
    return { ok: false, message: "Não foi possível descarregar o ficheiro neste ambiente." };
  }
}

function mapDbRecord(row) {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    teamId: row.team_id,
    teamName: row.team_name,
    teamMembers: row.team_members,
    type: row.type,
    cliente: row.cliente,
    acao: row.acao,
    quantidade: row.quantidade,
    desconto: row.desconto,
    barrisPrevistos: row.barris_previstos,
  };
}

export default function App() {
  const [selectedTeamId, setSelectedTeamId] = useState(() => {
    const stored = window.localStorage.getItem(TEAM_KEY);
    return stored ? Number(stored) : null;
  });
  const [activeView, setActiveView] = useState("home");
  const [records, setRecords] = useState([]);
  const [garrafaForm, setGarrafaForm] = useState(initialGarrafaForm);
  const [barrilForm, setBarrilForm] = useState(initialBarrilForm);
  const [feedback, setFeedback] = useState("");
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [csvPreview, setCsvPreview] = useState("");
  const [editingRecordId, setEditingRecordId] = useState(null);
  const [isSyncing, setIsSyncing] = useState(true);

  const loadRecords = useCallback(async () => {
    const { data, error } = await supabase.from(TABLE_NAME).select("*").order("created_at", { ascending: false });
    if (error) {
      console.error(error);
      setFeedback("Não foi possível sincronizar os registos com a base de dados.");
      setIsSyncing(false);
      return;
    }
    setRecords((data || []).map(mapDbRecord));
    setIsSyncing(false);
  }, []);

  useEffect(() => {
    if (selectedTeamId) window.localStorage.setItem(TEAM_KEY, String(selectedTeamId));
  }, [selectedTeamId]);

  useEffect(() => {
    loadRecords();
    const channel = supabase
      .channel("sm-cross-sell-records-live")
      .on("postgres_changes", { event: "*", schema: "public", table: TABLE_NAME }, () => loadRecords())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [loadRecords]);

  const selectedTeam = TEAMS.find((team) => team.id === selectedTeamId) || null;

  const results = useMemo(() => {
    const base = TEAMS.map((team) => ({ teamId: team.id, team: team.name, members: team.members, garrafaA: 0, garrafaB: 0, barril: 0, total: 0 }));
    records.forEach((record) => {
      const row = base.find((item) => item.teamId === record.teamId);
      if (!row) return;
      if (record.type === "garrafa") {
        if (record.acao === "A") row.garrafaA += Number(record.quantidade || 0);
        if (record.acao === "B") row.garrafaB += Number(record.quantidade || 0);
      }
      if (record.type === "barril") row.barril += Number(record.barrisPrevistos || 0);
      row.total = row.garrafaA + row.garrafaB + row.barril;
    });
    return base.sort((a, b) => b.total - a.total);
  }, [records]);

  const totalA = results.reduce((sum, row) => sum + row.garrafaA, 0);
  const totalB = results.reduce((sum, row) => sum + row.garrafaB, 0);
  const totalBarril = results.reduce((sum, row) => sum + row.barril, 0);

  const latestRecords = [...records].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 10);
  const allRecords = [...records].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  async function saveGarrafa(e) {
    e.preventDefault();
    if (!selectedTeam) return setFeedback("Seleciona primeiro a tua equipa.");
    if (!garrafaForm.cliente || !garrafaForm.quantidade) return setFeedback("Preenche cliente e quantidade.");
    const payload = {
      team_id: selectedTeam.id, team_name: selectedTeam.name, team_members: selectedTeam.members,
      type: "garrafa", cliente: garrafaForm.cliente.trim(), acao: garrafaForm.acao,
      quantidade: Number(garrafaForm.quantidade), desconto: null, barris_previstos: null,
    };
    if (editingRecordId) {
      const { error } = await supabase.from(TABLE_NAME).update(payload).eq("id", editingRecordId);
      if (error) return setFeedback("Não foi possível atualizar o registo de garrafas.");
      setEditingRecordId(null);
      setFeedback("Registo de garrafas atualizado com sucesso.");
    } else {
      const { error } = await supabase.from(TABLE_NAME).insert(payload);
      if (error) return setFeedback("Não foi possível guardar o registo de garrafas.");
      setFeedback("Registo de garrafas guardado com sucesso.");
    }
    setGarrafaForm(initialGarrafaForm);
    await loadRecords();
  }

  async function saveBarril(e) {
    e.preventDefault();
    if (!selectedTeam) return setFeedback("Seleciona primeiro a tua equipa.");
    if (!barrilForm.cliente || !barrilForm.barrisPrevistos) return setFeedback("Preenche cliente e barris previstos.");
    const payload = {
      team_id: selectedTeam.id, team_name: selectedTeam.name, team_members: selectedTeam.members,
      type: "barril", cliente: barrilForm.cliente.trim(), acao: null, quantidade: null,
      desconto: barrilForm.desconto.trim() || null, barris_previstos: Number(barrilForm.barrisPrevistos),
    };
    if (editingRecordId) {
      const { error } = await supabase.from(TABLE_NAME).update(payload).eq("id", editingRecordId);
      if (error) return setFeedback("Não foi possível atualizar o registo de barril.");
      setEditingRecordId(null);
      setFeedback("Registo de barril atualizado com sucesso.");
    } else {
      const { error } = await supabase.from(TABLE_NAME).insert(payload);
      if (error) return setFeedback("Não foi possível guardar o registo de barril.");
      setFeedback("Registo de barril guardado com sucesso.");
    }
    setBarrilForm(initialBarrilForm);
    await loadRecords();
  }

  async function resetDay() {
    const { error } = await supabase.from(TABLE_NAME).delete().neq("id", "00000000-0000-0000-0000-000000000000");
    if (error) return setFeedback("Não foi possível limpar os registos do dia.");
    setShowResetConfirm(false);
    setFeedback("Todos os registos do dia foram limpos com sucesso.");
    setCsvPreview("");
    await loadRecords();
  }

  function handleExport() {
    const result = exportToCsv(records);
    const csv = buildCsv(records);
    if (csv) setCsvPreview(csv);
    setFeedback(result.message);
  }

  async function handleCopyCsv() {
    const csv = buildCsv(records);
    if (!csv) return setFeedback("Ainda não existem registos para copiar.");
    try {
      await navigator.clipboard.writeText(csv);
      setCsvPreview(csv);
      setFeedback("CSV copiado para a área de transferência.");
    } catch {
      setCsvPreview(csv);
      setFeedback("Não foi possível copiar automaticamente. Usa a pré-visualização CSV abaixo.");
    }
  }

  function startEdit(record) {
    setSelectedTeamId(record.teamId);
    setEditingRecordId(record.id);
    setActiveView("registar");
    setFeedback(`Estás a editar o registo do cliente ${record.cliente}.`);
    if (record.type === "garrafa") {
      setGarrafaForm({ cliente: record.cliente, acao: record.acao || "A", quantidade: String(record.quantidade || "") });
      setBarrilForm(initialBarrilForm);
    } else {
      setBarrilForm({ cliente: record.cliente, desconto: record.desconto || "", barrisPrevistos: String(record.barrisPrevistos || "") });
      setGarrafaForm(initialGarrafaForm);
    }
  }

  function cancelEdit() {
    setEditingRecordId(null);
    setGarrafaForm(initialGarrafaForm);
    setBarrilForm(initialBarrilForm);
    setFeedback("Edição cancelada.");
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_#1e293b_0%,_#0f172a_48%,_#020617_100%)] text-white p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <header className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-5 flex-wrap">
              <div className="rounded-[28px] bg-white/95 p-3 shadow-2xl min-w-[180px] min-h-[96px] flex items-center justify-center overflow-hidden">
                <div className="flex items-center justify-center text-center px-4">
                  <span className="text-slate-900 font-black text-lg md:text-xl tracking-wide">Q1 SALES MEETING ALGARVE</span>
                </div>
              </div>
              <div>
                <h1 className="text-3xl md:text-4xl font-black mt-2 text-white">SM Cross Sell Battle</h1>
                <p className="text-slate-300 mt-2 max-w-2xl">App funcional para registo de ações no terreno, comparação entre equipas e exportação final para Excel, com imagem premium e sincronização via cloud.</p>
              </div>
            </div>
            <div className="rounded-3xl bg-white/10 px-5 py-4 border border-white/10 min-w-[280px] shadow-xl">
              <p className="text-xs uppercase tracking-[0.18em] text-amber-300">Equipa ativa</p>
              <p className="font-black text-xl text-white mt-1">{selectedTeam ? selectedTeam.name : "Nenhuma selecionada"}</p>
              <p className="text-sm text-slate-300">{selectedTeam ? selectedTeam.members : "Escolhe uma equipa para começar"}</p>
            </div>
          </div>
        </header>

        <section className="grid lg:grid-cols-[320px_1fr] gap-6">
          <aside className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-5 border border-white/10">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold">Equipas</h2>
              <span className="text-xs px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-300/20">6 ativas</span>
            </div>
            <div className="space-y-3">
              {TEAMS.map((team) => {
                const isActive = selectedTeamId === team.id;
                return (
                  <button key={team.id} onClick={() => setSelectedTeamId(team.id)} className={`w-full text-left rounded-2xl border p-4 transition ${isActive ? "border-amber-400 bg-gradient-to-r from-red-700 to-amber-500 text-white shadow-xl" : "border-white/10 bg-white/5 text-white hover:border-amber-400/50 hover:bg-white/10"}`}>
                    <p className="font-semibold">{team.name}</p>
                    <p className={`text-sm ${isActive ? "text-white/80" : "text-slate-300"}`}>{team.members}</p>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="space-y-6">
            <section className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
              <h2 className="text-xl font-semibold mb-4">Menu Principal</h2>
              <div className="grid md:grid-cols-3 gap-4">
                <button onClick={() => setActiveView("acoes")} className="rounded-[28px] bg-gradient-to-br from-slate-950 via-red-900 to-red-700 text-white p-6 text-left shadow-2xl border border-white/10">
                  <p className="text-sm uppercase tracking-wider text-amber-200">Botão 1</p>
                  <h3 className="text-2xl font-bold mt-2">Ações</h3>
                  <p className="mt-3 text-white/80 text-sm">Ver as imagens e detalhes da Opção A e da Opção B.</p>
                </button>
                <button onClick={() => setActiveView("resultados")} className="rounded-[28px] bg-gradient-to-br from-amber-500 via-amber-400 to-yellow-300 text-slate-950 p-6 text-left shadow-2xl border border-white/20">
                  <p className="text-sm uppercase tracking-wider text-slate-800/70">Botão 2</p>
                  <h3 className="text-2xl font-bold mt-2">Resultados</h3>
                  <p className="mt-3 text-slate-900/75 text-sm">Comparativo live entre equipas, separado por garrafas e barril.</p>
                </button>
                <button onClick={() => setActiveView("registar")} className="rounded-[28px] bg-gradient-to-br from-emerald-700 via-green-600 to-lime-400 text-white p-6 text-left shadow-2xl border border-white/10">
                  <p className="text-sm uppercase tracking-wider text-emerald-100">Botão 3</p>
                  <h3 className="text-2xl font-bold mt-2">Registar Ações</h3>
                  <p className="mt-3 text-white/80 text-sm">Registar garrafas e propostas de barril só quando há efetividade.</p>
                </button>
              </div>
            </section>

            {activeView === "acoes" && (
              <section className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
                <div className="flex items-center justify-between mb-5">
                  <h2 className="text-xl font-semibold">Campanhas Ativas</h2>
                  <span className="text-sm px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 border border-amber-300/20">2 ações cruzadas</span>
                </div>
                <div className="grid md:grid-cols-2 gap-5">
                  {ACTIONS.map((action) => (
                    <div key={action.id} className="rounded-[28px] border border-white/10 p-6 bg-white/5 min-h-[250px] flex flex-col justify-between shadow-xl">
                      <div>
                        <p className="text-sm uppercase tracking-wider text-amber-300">Imagem da campanha</p>
                        <h3 className="text-2xl font-bold mt-2 text-white">{action.title}</h3>
                        <p className="text-slate-300 mt-1">{action.subtitle}</p>
                        <p className="mt-4 text-sm text-slate-400">{action.desc}</p>
                      </div>
                      <div className="mt-6 rounded-2xl bg-slate-950/40 border border-white/10 p-4 overflow-hidden">
                        <div className="rounded-xl bg-white min-h-[360px] flex items-center justify-center text-center px-6">
                          <div>
                            <p className="text-slate-900 font-black text-xl">Imagem da campanha {action.id}</p>
                            <p className="text-slate-600 mt-3">A imagem final será carregada mais tarde.</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {activeView === "resultados" && (
              <section className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10 space-y-6">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h2 className="text-xl font-semibold">Resultados em Direto</h2>
                    <p className="text-slate-300 mt-1">Visível para todos, com comparação total entre equipas e separação por Ação A, Ação B e Barril.</p>
                  </div>
                  {selectedTeam && selectedTeam.name === "Summer" && (
                    <div className="flex gap-3">
                      <button onClick={handleExport} className="px-4 py-3 rounded-2xl bg-gradient-to-r from-slate-950 to-red-700 text-white font-medium shadow-xl">Exportar Excel</button>
                      <button onClick={handleCopyCsv} className="px-4 py-3 rounded-2xl bg-gradient-to-r from-emerald-700 to-green-500 text-white font-medium shadow-xl">Copiar CSV</button>
                      <button onClick={() => setShowResetConfirm(true)} className="px-4 py-3 rounded-2xl bg-white border border-red-200 text-red-600 font-medium">Limpar Dia</button>
                    </div>
                  )}
                </div>

                {feedback && <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/20 px-4 py-3 text-emerald-200">{feedback}</div>}

                {showResetConfirm && selectedTeam && selectedTeam.name === "Summer" && (
                  <div className="rounded-2xl bg-red-500/10 border border-red-400/20 px-4 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                    <p className="text-red-200 font-medium">Confirmas que queres limpar todos os registos do dia?</p>
                    <div className="flex gap-3">
                      <button onClick={() => setShowResetConfirm(false)} className="px-4 py-2 rounded-xl bg-white/10 border border-white/10 text-white">Cancelar</button>
                      <button onClick={resetDay} className="px-4 py-2 rounded-xl bg-gradient-to-r from-red-700 to-red-500 text-white">Confirmar limpeza</button>
                    </div>
                  </div>
                )}

                <div className="grid md:grid-cols-3 gap-4">
                  <div className="rounded-[28px] bg-white/5 p-5 border border-white/10 shadow-xl"><p className="text-sm text-amber-300">Garrafas A</p><p className="text-4xl font-black mt-2 text-white">{totalA}</p></div>
                  <div className="rounded-[28px] bg-white/5 p-5 border border-white/10 shadow-xl"><p className="text-sm text-amber-300">Garrafas B</p><p className="text-4xl font-black mt-2 text-white">{totalB}</p></div>
                  <div className="rounded-[28px] bg-white/5 p-5 border border-white/10 shadow-xl"><p className="text-sm text-amber-300">Barril</p><p className="text-4xl font-black mt-2 text-white">{totalBarril}</p></div>
                </div>

                <div className="overflow-x-auto rounded-[28px] border border-white/10 bg-slate-950/30">
                  <table className="w-full text-left bg-transparent">
                    <thead className="bg-white/5 text-amber-300">
                      <tr><th className="px-4 py-3">#</th><th className="px-4 py-3">Equipa</th><th className="px-4 py-3">Elementos</th><th className="px-4 py-3">Ação A</th><th className="px-4 py-3">Ação B</th><th className="px-4 py-3">Barril</th><th className="px-4 py-3">Total</th></tr>
                    </thead>
                    <tbody>
                      {results.map((row, idx) => (
                        <tr key={row.team} className="border-t border-white/5">
                          <td className="px-4 py-4 font-bold">#{idx + 1}</td>
                          <td className="px-4 py-4 font-semibold">{row.team}</td>
                          <td className="px-4 py-4 text-sm text-slate-300">{row.members}</td>
                          <td className="px-4 py-4">{row.garrafaA}</td>
                          <td className="px-4 py-4">{row.garrafaB}</td>
                          <td className="px-4 py-4">{row.barril}</td>
                          <td className="px-4 py-4 text-lg font-black text-amber-300">{row.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {activeView === "registar" && (
              <section className="grid xl:grid-cols-2 gap-6">
                <div className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
                  <div className="flex items-center justify-between mb-5">
                    <div><h2 className="text-xl font-semibold">Registar Garrafas</h2><p className="text-slate-300 text-sm mt-1">Cliente + Ação A/B + quantidade efetiva.</p></div>
                    <span className="text-xs px-3 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-300/20">Garrafa</span>
                  </div>
                  {editingRecordId && garrafaForm.cliente !== "" && (
                    <div className="mb-4 rounded-2xl bg-amber-400/10 border border-amber-300/20 px-4 py-3 flex items-center justify-between gap-3">
                      <p className="text-amber-200 text-sm font-medium">Estás a editar um registo de garrafas.</p>
                      <button type="button" onClick={cancelEdit} className="px-3 py-2 rounded-xl bg-white/10 border border-amber-300/20 text-amber-200 text-sm">Cancelar edição</button>
                    </div>
                  )}
                  <form onSubmit={saveGarrafa} className="space-y-4">
                    <input className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3 placeholder:text-slate-500" placeholder="Nome do cliente" value={garrafaForm.cliente} onChange={(e) => setGarrafaForm((prev) => ({ ...prev, cliente: e.target.value }))} />
                    <select className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3" value={garrafaForm.acao} onChange={(e) => setGarrafaForm((prev) => ({ ...prev, acao: e.target.value }))}>
                      <option value="A">Ação A</option><option value="B">Ação B</option>
                    </select>
                    <input className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3 placeholder:text-slate-500" placeholder="Quantidade de caixas" type="number" min="1" value={garrafaForm.quantidade} onChange={(e) => setGarrafaForm((prev) => ({ ...prev, quantidade: e.target.value }))} />
                    <input className="w-full border border-white/10 bg-white/5 rounded-2xl px-4 py-3 text-slate-300" readOnly value={selectedTeam ? `${selectedTeam.name} · ${selectedTeam.members}` : "Seleciona uma equipa"} />
                    <button className="w-full px-5 py-3 rounded-2xl bg-gradient-to-r from-emerald-700 to-green-500 text-white font-medium shadow-xl">{editingRecordId && garrafaForm.cliente !== "" ? "Atualizar Registo Garrafas" : "Guardar Registo Garrafas"}</button>
                  </form>
                </div>

                <div className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
                  <div className="flex items-center justify-between mb-5">
                    <div><h2 className="text-xl font-semibold">Registar Barril</h2><p className="text-slate-300 text-sm mt-1">Cliente + desconto + barris previstos.</p></div>
                    <span className="text-xs px-3 py-1 rounded-full bg-amber-400/15 text-amber-300 border border-amber-300/20">Barril</span>
                  </div>
                  {editingRecordId && barrilForm.cliente !== "" && (
                    <div className="mb-4 rounded-2xl bg-amber-400/10 border border-amber-300/20 px-4 py-3 flex items-center justify-between gap-3">
                      <p className="text-amber-200 text-sm font-medium">Estás a editar um registo de barril.</p>
                      <button type="button" onClick={cancelEdit} className="px-3 py-2 rounded-xl bg-white/10 border border-amber-300/20 text-amber-200 text-sm">Cancelar edição</button>
                    </div>
                  )}
                  <form onSubmit={saveBarril} className="space-y-4">
                    <input className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3 placeholder:text-slate-500" placeholder="Nome do cliente" value={barrilForm.cliente} onChange={(e) => setBarrilForm((prev) => ({ ...prev, cliente: e.target.value }))} />
                    <input className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3 placeholder:text-slate-500" placeholder="Desconto proposto" value={barrilForm.desconto} onChange={(e) => setBarrilForm((prev) => ({ ...prev, desconto: e.target.value }))} />
                    <input className="w-full border border-white/10 bg-slate-950/30 text-white rounded-2xl px-4 py-3 placeholder:text-slate-500" placeholder="Barris previstos" type="number" min="1" value={barrilForm.barrisPrevistos} onChange={(e) => setBarrilForm((prev) => ({ ...prev, barrisPrevistos: e.target.value }))} />
                    <input className="w-full border border-white/10 bg-white/5 rounded-2xl px-4 py-3 text-slate-300" readOnly value={selectedTeam ? `${selectedTeam.name} · ${selectedTeam.members}` : "Seleciona uma equipa"} />
                    <button className="w-full px-5 py-3 rounded-2xl bg-gradient-to-r from-slate-950 to-red-700 text-white font-medium shadow-xl">{editingRecordId && barrilForm.cliente !== "" ? "Atualizar Registo Barril" : "Guardar Registo Barril"}</button>
                  </form>
                </div>
              </section>
            )}

            {activeView === "home" && (
              <section className="bg-white/5 backdrop-blur-xl rounded-[32px] shadow-2xl p-6 border border-white/10">
                <h2 className="text-xl font-semibold text-white">Pronta para o terreno</h2>
                <p className="text-slate-300 mt-2">Seleciona a tua equipa à esquerda e usa os três botões principais para consultar as ações, acompanhar os resultados em direto ou registar vendas efetivas de garrafas e barril.</p>
                <div className="mt-4 rounded-2xl bg-white/5 border border-white/10 px-4 py-3 text-slate-300 text-sm">Estado da sincronização: <span className="font-semibold text-white">{isSyncing ? "a sincronizar..." : "online"}</span></div>
                {feedback && <div className="mt-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/20 px-4 py-3 text-emerald-200">{feedback}</div>}
              </section>
            )}
          </main>
        </section>
      </div>
    </div>
  );
}
