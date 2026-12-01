# Ponto no Supabase (v127, 01/12/2026)

- Projeto Supabase **Pauvan** (`femgccunajvbadimfrmo`, São Paulo).
- Função `ponto` (`supabase/ponto/index.ts` + `shim.js`): roda o **Ponto.gs** do Apps Script sem mudanças, sobre o banco.
  O código do Ponto.gs fica na tabela `ponto.codigo` (nome `Ponto.gs`) — atualizar lá quando o Ponto.gs mudar.
- Dados: `ponto.linhas` (uma linha por linha de cada aba da planilha PONTO PAUVAN), `ponto.props`, `ponto.estado` (versão).
- Login/PIN, push, anexos, fotos e áudios do relógio continuam no Apps Script (ações internas `pontoSupa*`, com a chave `SUPA_CHAVE`).
- A planilha PONTO PAUVAN vira espelho (gatilho `supaEspelhar` a cada 5 min + logo depois de cada gravação pelo app).
  Edição de valor à mão na planilha vai para o banco (gatilho `supaEditou`); inserir/apagar linha à mão não vai.
- Voltar para o Apps Script: rodar `supaDesligar()` no editor e trocar o `API_URL` do index.html de volta.
