from pathlib import Path
import time
import urllib.parse
import urllib.request

# Diccionario completo: Nombre de archivo -> (URL directa principal, Query de respaldo por si cambia el link)
SOURCES = {
    # --- ITEM 1: Lógica Algorítmica (Simply Wall St) ---
    "01_SimplyWallSt_Valuation_Model.md": (
        "https://raw.githubusercontent.com/SimplyWallSt/Company-Analysis-Model/master/MODEL.md",
        None,
    ),
    # --- ITEM 2: Papers y Datasets por Industria de Damodaran (NYU Stern) ---
    "02_Damodaran_Financial_Service_Firms.pdf": (
        "https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/finfirm09.pdf",
        "Valuing Financial Service Firms Damodaran filetype:pdf",
    ),
    "02_Damodaran_Cyclical_And_Commodity.pdf": (
        "https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/commodity.pdf",
        "Ups and Downs Valuing Cyclical and Commodity Companies Damodaran filetype:pdf",
    ),
    "02_Damodaran_Young_Growth_Companies.pdf": (
        "https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/younggrowth.pdf",
        "Valuing Young Start-up and Growth Companies Damodaran filetype:pdf",
    ),
    "02_Damodaran_RnD_Intangibles.pdf": (
        "https://pages.stern.nyu.edu/~adamodar/pdfiles/papers/R&D.pdf",
        "Research and Development Expenses Implications for Profitability and Valuation Damodaran filetype:pdf",
    ),
    # Tablas Excel con WACC, Betas y Márgenes por industria para anclar el motor:
    "02_Dataset_WACC_By_Sector.xls": (
        "https://pages.stern.nyu.edu/~adamodar/pc/datasets/wacc.xls",
        None,
    ),
    "02_Dataset_Betas_By_Sector.xls": (
        "https://pages.stern.nyu.edu/~adamodar/pc/datasets/betas.xls",
        None,
    ),
    "02_Dataset_Margins_By_Sector.xls": (
        "https://pages.stern.nyu.edu/~adamodar/pc/datasets/margin.xls",
        None,
    ),
    # --- ITEM 3: Papers de Michael Mauboussin (Morgan Stanley / Credit Suisse) ---
    "03_Mauboussin_What_Does_PE_Multiple_Mean.pdf": (
        "https://www.morganstanley.com/im/publication/insights/articles/article_whatdoesapriceearningsmultiplemean.pdf",
        "What Does a Price-Earnings Multiple Mean Mauboussin filetype:pdf",
    ),
    "03_Mauboussin_ROIC_And_Common_Issues.pdf": (
        "https://www.morganstanley.com/im/publication/insights/articles/article_returnoninvestedcapital.pdf",
        "Return on Invested Capital How to Calculate ROIC Mauboussin filetype:pdf",
    ),
    "03_Mauboussin_The_Base_Rate_Book_Fade_Rates.pdf": (
        "https://www.credit-suisse.com/media/assets/corporate/docs/about-us/research/publications/the-base-rate-book.pdf",
        "The Base Rate Book Mauboussin filetype:pdf",
    ),
    "03_Mauboussin_Intangibles_And_Expectations.pdf": (
        "https://www.morganstanley.com/im/publication/insights/articles/article_onejob.pdf",
        "One Job Expectations and the Role of Intangible Investments Mauboussin filetype:pdf",
    ),
    # --- ITEM 4: Estándares REITs (NAREIT), Sectores (GICS) y Morningstar ---
    "04_NAREIT_FFO_White_Paper.pdf": (
        "https://www.reit.com/sites/default/files/media/PDFs/FinancialReporting/Nareit-FFO-White-Paper-2018-Restatement.pdf",
        "Nareit Funds From Operations White Paper 2018 filetype:pdf",
    ),
    "04_GICS_Methodology_SP_MSCI.pdf": (
        "https://www.msci.com/documents/1296102/11185224/GICS+Methodology+2020.pdf",
        "GICS Methodology MSCI S&P Dow Jones Indices filetype:pdf",
    ),
    "04_Morningstar_Equity_Research_Methodology.pdf": (
        "https://www.morningstar.com/content/dam/marketing/shared/research/methodology/685167-Morningstar_Equity_Research_Methodology.pdf",
        "Morningstar Equity Research Methodology Discounted Cash Flow filetype:pdf",
    ),
}

output_dir = Path("./fuentes_valuacion")
output_dir.mkdir(exist_ok=True)

# Headers simulando un navegador real para evitar bloqueos 403 de Morgan Stanley / MSCI
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    "Accept": "application/pdf,text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.5",
}


def download_file(url: str, dest: Path) -> bool:
  req = urllib.request.Request(url, headers=HEADERS)
  with urllib.request.urlopen(req, timeout=20) as response:
    content = response.read()
    # Verificar que si esperamos un PDF no nos haya devuelto una página HTML de error
    if dest.suffix == ".pdf" and not content.startswith(b"%PDF"):
      raise ValueError(
          "El servidor devolvió un HTML en lugar de un PDF directo."
      )
    with open(dest, "wb") as out_file:
      out_file.write(content)
  return True


def search_fallback_pdf(query: str) -> str | None:
  """Intenta buscar un espejo del PDF si el link corporativo cambió."""
  try:
    from duckduckgo_search import DDGS

    with DDGS() as ddgs:
      results = list(ddgs.text(query, max_results=5))
      for r in results:
        href = r.get("href", "")
        if ".pdf" in href.lower():
          return href
  except ImportError:
    pass
  except Exception:
    pass
  return None


print(f"Descargando {len(SOURCES)} fuentes en: {output_dir.resolve()}\n")
failed_manual_links = []

for filename, (url, fallback_query) in SOURCES.items():
  dest_path = output_dir / filename
  try:
    download_file(url, dest_path)
    print(f"[OK] {filename}")
  except Exception as e:
    print(f"[WARN] Link primario falló para {filename} ({e}).")
    downloaded_via_fallback = False

    if fallback_query:
      print(f"       -> Buscando mirror alternativo para {filename}...")
      alt_url = search_fallback_pdf(fallback_query)
      if alt_url:
        try:
          download_file(alt_url, dest_path)
          print(f"[OK - MIRROR] {filename} descargado desde {alt_url}")
          downloaded_via_fallback = True
        except Exception:
          pass

    if not downloaded_via_fallback:
      search_url = f"https://www.google.com/search?q={urllib.parse.quote(fallback_query or filename)}"
      failed_manual_links.append((filename, search_url))
      print(f"[PENDIENTE] {filename} requiere descarga manual.")

  time.sleep(0.5)

if failed_manual_links:
  print("\n" + "=" * 60)
  print("ARCHIVOS CON PROTECCIÓN ANTI-BOT (Click para bajar del 1er resultado):")
  print("=" * 60)
  for fname, s_url in failed_manual_links:
    print(f"- {fname}:\n  {s_url}")