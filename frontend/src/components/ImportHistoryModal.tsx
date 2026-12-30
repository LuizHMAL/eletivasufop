import React, { useRef, useState } from 'react';
import axios from 'axios';
import './ModalsAndAdmin.css';

interface ImportHistoryModalProps {
  open: boolean;
  apiBaseUrl: string;
  importingPdf?: boolean;
  onClose: () => void;
  onParsedContent: (filename: string, rawContent: string) => void;
  onSelectPdfFile?: (file: File) => void;
}

export const ImportHistoryModal: React.FC<ImportHistoryModalProps> = ({
  open,
  apiBaseUrl,
  importingPdf = false,
  onClose,
  onParsedContent,
  onSelectPdfFile,
}) => {
  const [tab, setTab] = useState<'sheets' | 'arquivo' | 'pdf'>('sheets');
  const [sheetsUrl, setSheetsUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const handleImportSheets = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    const trimmed = sheetsUrl.trim();
    if (!trimmed) {
      setErro('Cole o link da sua planilha do Google Sheets.');
      return;
    }

    setLoading(true);
    try {
      const res = await axios.post<{ csv_text: string; filename: string }>(
        `${apiBaseUrl}/api/historico/importar-sheets`,
        { url: trimmed }
      );
      onParsedContent(res.data.filename, res.data.csv_text);
      setSheetsUrl('');
      onClose();
    } catch (err: unknown) {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : 'Não foi possível ler o Google Sheets. Verifique se o link está compartilhado como "Qualquer pessoa com o link pode ver".';
      setErro(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErro(null);
    setLoading(true);
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const arrayBuf = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        const res = await axios.post<{ csv_text: string; filename: string }>(
          `${apiBaseUrl}/api/historico/importar-xlsx`,
          { filename: file.name, content_base64: btoa(binary) }
        );
        onParsedContent(res.data.filename, res.data.csv_text);
      } else {
        const text = await file.text();
        onParsedContent(file.name, text);
      }
      onClose();
    } catch (err: unknown) {
      const msg =
        axios.isAxiosError(err) && err.response?.data?.detail
          ? String(err.response.data.detail)
          : 'Não foi possível ler o arquivo. Use Google Sheets, .xlsx, .csv ou .json.';
      setErro(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ufopModalOverlay" onClick={onClose}>
      <div className="ufopModalCard" onClick={(e) => e.stopPropagation()}>
        <div className="ufopModalHeader">
          <div>
            <h3>Importar Grade ou Histórico</h3>
            <p>Escolha Google Sheets, Excel/CSV/JSON ou PDF oficial da UFOP</p>
          </div>
          <button type="button" className="ufopModalClose" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>

        <div className="ufopModalBody">
          <div className="ufopTabRow" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <button
              type="button"
              className={`ufopTabBtn ${tab === 'sheets' ? 'ufopTabBtnActive' : ''}`}
              onClick={() => {
                setTab('sheets');
                setErro(null);
              }}
            >
              Google Sheets
            </button>
            <button
              type="button"
              className={`ufopTabBtn ${tab === 'arquivo' ? 'ufopTabBtnActive' : ''}`}
              onClick={() => {
                setTab('arquivo');
                setErro(null);
              }}
            >
              JSON / Planilha
            </button>
            <button
              type="button"
              className={`ufopTabBtn ${tab === 'pdf' ? 'ufopTabBtnActive' : ''}`}
              onClick={() => {
                setTab('pdf');
                setErro(null);
              }}
            >
              PDF UFOP
            </button>
          </div>

          {erro && <div className="ufopErrorBox">{erro}</div>}

          {tab === 'sheets' ? (
            <form onSubmit={handleImportSheets} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div className="ufopField">
                <label htmlFor="sheets-url-input">Link da Planilha do Google Sheets</label>
                <input
                  id="sheets-url-input"
                  type="url"
                  className="ufopInput"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={sheetsUrl}
                  onChange={(e) => setSheetsUrl(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="ufopHelpBox">
                <strong>Como funciona:</strong> no Google Sheets, clique em <em>Compartilhar</em> e deixe como{' '}
                <strong>Qualquer pessoa com o link (Leitor)</strong>. O sistema lê automaticamente os códigos das
                disciplinas da UFOP (ex.: <code>CSI101</code>, <code>CEA050</code>, <code>CSIA04</code>) e marca seus
                pré-requisitos.
              </div>

              <button type="submit" className="ufopPrimaryBtn" disabled={loading}>
                {loading ? 'Lendo planilha do Google Sheets...' : 'Importar do Google Sheets'}
              </button>
            </form>
          ) : tab === 'arquivo' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv,.tsv,.json,.txt,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
              <div
                className="ufopDropZone"
                onClick={() => !loading && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
              >
                <div style={{ fontWeight: 700, fontSize: '0.94rem', color: '#0f172a' }}>
                  {loading ? 'Processando arquivo...' : 'Clique para escolher sua planilha ou backup'}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.3rem' }}>
                  Aceita Excel (.xlsx), CSV, Google Sheets exportado ou Backup (.json)
                </div>
              </div>
              <div className="ufopHelpBox">
                Você pode subir uma planilha com os códigos das disciplinas já cursadas ou um arquivo{' '}
                <strong>.json</strong> exportado anteriormente pelo Eletivas UFOP.
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <input
                ref={pdfInputRef}
                type="file"
                accept="application/pdf,.pdf"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f && onSelectPdfFile) {
                    onSelectPdfFile(f);
                    onClose();
                  }
                }}
              />
              <div
                className="ufopDropZone"
                onClick={() => !importingPdf && pdfInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && pdfInputRef.current?.click()}
              >
                <div style={{ fontWeight: 700, fontSize: '0.94rem', color: '#0f172a' }}>
                  {importingPdf ? 'Lendo PDF da UFOP...' : 'Clique para enviar a Matriz Curricular em PDF'}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.3rem' }}>
                  Aceita o PDF oficial de matriz curricular da PROGRAD / UFOP de qualquer curso
                </div>
              </div>
              <div className="ufopHelpBox">
                Ideal para carregar uma grade curricular de outro curso ou campus da UFOP que ainda não esteja na lista
                padrão do ICEA.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
