ccdc mercury をオープンソースのものを使ってオープンソースで構築したいです。そのためのccdc mercuryの主要な仕様を調べてください。

---

以下に、**CCDC Mercury をオープンソース技術で再構築するための主要仕様**として整理します。結論から申しますと、最初に作るべき中核は、**結晶構造ファイルの読込・対称操作・結晶パッキング生成・3D表示・接触解析・画像/構造書出し**を備えた、独立した結晶構造ビューア兼解析環境です。CSD に基づく統計・予測・知識ベース機能は、後段の拡張機能として分けて扱うのが安全です。

## 1. 位置づけとライセンス上の前提

Mercury は CCDC が提供する結晶構造の可視化・解析ソフトウェアで、3D 結晶構造の表示、結晶パッキングの探索、相互作用の確認、画像生成などを中心に構成されています。公式説明では、Mercury は結晶構造の 3D 可視化と結晶パッキング探索のための包括的なツールとされています。([CCDC][1])

また、Mercury には無償版とライセンス版があり、無償版は CSD-Community の一部として提供され、非商用利用に限定されます。ライセンス版では、フル CSD へのアクセスや編集、void 解析、グラフセット、チャート、レポート、コンフォメーション解析、創薬関連機能などが追加されます。([CCDC][1])

オープンソースで構築する場合は、**Mercury そのものの複製**ではなく、**Mercury 相当の結晶構造ビューア/解析環境を独立実装する**という整理が大切です。特に、CSD 本体、Mogul、IsoStar、CSD-Materials、CSD-Discovery などに由来するデータや知識ベースは CCDC の資産に関わるため、オープンデータと独自実装で置き換える設計にする必要があります。Mercury 4.0 の論文でも、Mogul は CSD 由来の結合長・角度・ねじれ角・環配座の分布を用い、IsoStar は分子間相互作用の散布図や等高線を提供する知識ベースとして説明されています。([Crystallography Journals Online][2])

## 2. Mercury の主要仕様

| 領域                                  | Mercury の主要仕様                                                                                                                                                                                                                                                                                                          | オープンソース実装で必要になる要件                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **構造ファイル入出力**                | 分子・結晶構造として `.mry`、`.mryx`、MOL/SDF、MOL2、PDB/ENT、XYZ、CIF/CMF、mmCIF、CSSR、SHELX `.res/.ins` などを扱います。書出しは MOL、MOL2、PDB、XYZ、CIF、mmCIF、SHELX に加え、BMP、JPEG、PNG、POV-Ray、TIFF、PDF などの画像/文書形式にも対応します。([CCDC Home][3])                                                   | CIF/mmCIF/PDB/SHELX/MOL/SDF/XYZ/MOL2 の読込・書出し。単位格子、空間群、対称操作、原子座標、占有率、異方性変位パラメータ、結合情報を内部モデルとして保持すること。   |
| **3D 可視化**                         | 分子構造と結晶構造をインタラクティブに表示し、表示スタイルの選択、注釈、高解像度画像、動画、3D プリント用ファイル出力を扱えます。([CCDC][4])                                                                                                                                                                                | 原子・結合・球棒・空間充填・ワイヤーフレーム・ラベル・選択・注釈・カメラ制御・高解像度画像出力を備えること。将来的には STL/VRML などの 3D モデル出力も対象。        |
| **結晶パッキング表示**                | 任意数の単位格子にわたるパッキング図、単位格子の追跡、表示の成長、結晶内接触の確認ができます。公式ページでは、packing diagrams、least-squares planes、Miller planes、結晶のスライス表示、模擬回折パターンが挙げられています。([CCDC][1])                                                                                    | 空間群から対称等価原子・分子を生成し、a/b/c 軸方向のセル拡張、範囲指定、近接分子生成、単位格子表示、結晶軸表示を実装すること。                                      |
| **対称操作・格子操作**                | Mercury 4.0 の説明では、対称操作による分子変換、反転、並進、空間群設定、原点移動、部分群への変換など、結晶学的な編集操作が説明されています。([Crystallography Journals Online][2])                                                                                                                                          | 空間群ライブラリ、対称演算子、原点シフト、格子変換、標準化、プリミティブセル変換、スーパーセル生成を扱うこと。                                                      |
| **結合・距離・角度・接触解析**        | 水素結合、短い非結合接触、ユーザー指定接触を表示できます。たとえば Cl...O を 2–4 Å で指定するような接触検索が公式機能として示されています。([CCDC][1])                                                                                                                                                                      | 距離、結合角、ねじれ角、分子間距離、H 結合判定、van der Waals 接触、任意元素ペア接触、閾値指定、接触ネットワーク表示を実装すること。                                |
| **分子シェル・近接分子生成**          | Mercury 4.0 では、選択分子、部分構造、クラスターを基準に、指定距離内の近接分子を生成する molecular shells 機能が説明されています。芳香環相互作用についても、環選択と van der Waals 重なりを用いた近接分子探索が述べられています。([Crystallography Journals Online][2])                                                     | 選択対象から指定半径内の対称生成分子を抽出し、分子単位で近傍リストを構築すること。芳香環、金属配位、π 相互作用などは拡張解析として設計。                            |
| **構造編集**                          | Mercury 4.0 では、結合タイプ、元素、原子追加、水素付加、対称性、単位格子設定などの編集が説明されています。商用データシートでも、水素の正規化、分子変換、構造反転、対称性・格子中心・単位格子変更、SMILES からの分子生成などが挙げられています。([Crystallography Journals Online][2])                                       | 原子追加/削除、元素変更、結合編集、水素付加、座標変換、分子反転、セル編集、空間群編集、SMILES 読込を段階的に実装すること。                                          |
| **熱振動楕円体・多面体表示**          | Mercury の製品ページでは、ellipsoids、polyhedra、packing diagrams、Miller planes、voids、BFDH morphologies の表示が機能として挙げられています。([CCDC][4])                                                                                                                                                                  | ADP から熱振動楕円体を描画し、金属中心や配位多面体を生成すること。確率レベル、主軸、異方性/等方性の扱いを指定できるとよいです。                                     |
| **Miller 面・最小二乗平面・スライス** | Mercury では least-squares planes、Miller planes、結晶のスライス表示が公式機能として示されています。([CCDC][1])                                                                                                                                                                                                             | hkl 指定による Miller 面、任意原子群からの最小二乗平面、平面距離、面間角、クリッピング/スライス表示を実装すること。                                                 |
| **PXRD・回折関連**                    | 無償版/有償版の機能表では PXRD パターンのシミュレーションが挙げられており、有償側では PXRD パターン比較も示されています。                                                                                                                                                                                                   | CIF から粉末 X 線回折パターンを計算し、波長、2θ 範囲、ピーク幅、強度正規化、実測データとの比較を扱うこと。                                                          |
| **void・pore・空間解析**              | ライセンス版機能として voids が示され、商用データシートでは void volume/properties、pore analyser も挙げられています。Hydrate/Solvate Analyser では、voids と同様の方法で水や溶媒の占有空間を評価すると説明されています。([CCDC][4])                                                                                        | プローブ半径指定の空隙探索、格子内グリッド、分子表面、連結空隙、空隙体積、チャネル判定を実装すること。                                                              |
| **データ解析・プロット**              | Mercury 4.0 では、CSV/TSV の読込、統計量、相関行列、PCA、ヒストグラム、極ヒストグラム、散布図、ヒートマップ、3D ビューアとの連動が説明されています。([Crystallography Journals Online][2])                                                                                                                                  | 構造群の表形式管理、フィルタ、散布図、ヒストグラム、相関、PCA、選択構造と 3D 表示の同期、CSV/TSV 書出しを備えること。                                               |
| **CSD-Materials 系の高度解析**        | Motif Search、Crystal Packing Feature Search、Crystal Packing Similarity、BFDH Morphology、Hydrogen Bond Propensity、Co-Crystal Design、Full Interaction Maps、Hydrate/Solvate Analyser、Conformer Generator などが Mercury から利用できる CSD-Materials 機能として説明されています。([Crystallography Journals Online][2]) | オープンソース版では、まず類似パッキング検索、モチーフ検索、H 結合ネットワーク比較を独自実装し、統計モデルは COD などのオープンデータから再構築する必要があります。 |
| **計算化学連携**                      | Mercury 4.0 では、MOPAC による構造最適化、結合次数割当、静電ポテンシャル計算、AM1/MNDO/PM3/PM6/PM7/RM1 などの Hamiltonian、UNI 分子間ポテンシャルによる相互作用エネルギー表示が説明されています。([Crystallography Journals Online][2])                                                                                     | 外部計算エンジンとの連携をプラグイン化し、最適化、電荷、静電ポテンシャル、分子間相互作用エネルギー表示を段階的に追加すること。                                      |
| **Python API・自動化**                | Mercury 4.0 では、CSD Python API を Mercury 内から実行し、構造ファイル、レポート、スプレッドシートを生成できると説明されています。([Crystallography Journals Online][2])                                                                                                                                                    | Python スクリプト実行、構造オブジェクト API、選択構造へのアクセス、バッチ処理、プラグイン、レポート生成を提供すること。                                             |
| **実行環境・描画要件**                | CSD Portfolio の現在のシステム要件では、Windows、Linux、macOS を対象とし、3D グラフィックス製品では OpenGL 2.1 対応ドライバが必要とされています。最小メモリは 8 GB、完全インストールには大きなディスク容量が示されています。([CCDC Home][5])                                                                                | クロスプラットフォーム対応、GPU 付き 3D 表示、OpenGL/WebGL/Vulkan 等の描画基盤、低スペック環境での軽量表示、大規模構造での遅延生成・LOD を設計すること。            |

## 3. オープンソース版としての優先実装範囲

最初の実装では、次の範囲を **MVP** として切り出すのがよさそうです。

| 優先度     | 実装対象              | 内容                                                       |
| ---------- | --------------------- | ---------------------------------------------------------- |
| **最優先** | 構造ファイル読込      | CIF、mmCIF、PDB、SHELX、MOL/SDF、XYZ、MOL2                 |
| **最優先** | 結晶データモデル      | 単位格子、空間群、対称操作、原子、結合、分子、占有率、ADP  |
| **最優先** | 3D 表示               | 原子・結合・単位格子・ラベル・表示スタイル・選択・測定     |
| **最優先** | 結晶パッキング        | 対称操作による分子生成、セル拡張、近接分子生成             |
| **最優先** | 接触解析              | H 結合、短接触、任意元素ペア距離、接触ネットワーク         |
| **高**     | 画像/構造書出し       | PNG/SVG/PDF、CIF/PDB/XYZ/SDF など                          |
| **高**     | 平面・スライス        | Miller 面、最小二乗平面、結晶スライス                      |
| **高**     | 熱振動楕円体          | ADP 表示、確率楕円体、主軸表示                             |
| **中**     | PXRD シミュレーション | CIF から粉末回折パターンを生成                             |
| **中**     | void 解析             | プローブ半径ベースの空隙体積・チャネル探索                 |
| **中**     | 構造編集              | 原子・結合・水素・セル・空間群・SMILES 入力                |
| **後段**   | 統計/知識ベース       | Mogul/IsoStar 相当の統計分布をオープンデータから独自構築   |
| **後段**   | 材料・創薬機能        | HBP、FIM、packing similarity、co-crystal、docking 連携など |

特に、CSD 由来の知識ベースを使わずに再構築する場合、COD などのオープンデータを用いた統計基盤が候補になります。COD は有機・無機・金属有機・鉱物の結晶構造を収集するオープンアクセスデータベースで、データは public domain / CC0 とされています。([Qiserver][6])

## 4. オープンソース構築に使える主要コンポーネント候補

| 用途                             | 候補                  | 役割                                                                                                                                                                 |
| -------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CIF/mmCIF/PDB と対称性処理**   | Gemmi                 | PDB、PDBx/mmCIF、CIF、小分子、結晶対称性、3D グリッドを扱える C++/Python ライブラリです。化学結晶学や CIF を用いる分野でも利用できると説明されています。([Gemmi][7]) |
| **結晶学アルゴリズム全般**       | cctbx                 | 結晶対称性、幾何拘束、反射データ、ADP、X 線散乱、PDB/CIF/反射データ I/O などを扱う crystallographic toolbox です。([CCTBX][8])                                       |
| **空間群・対称性標準化**         | spglib                | 対称操作の探索、空間群タイプ同定、Wyckoff 位置、構造標準化、プリミティブセル生成などを扱うライブラリで、BSD-3-Clause ライセンスです。([Spglib][9])                   |
| **化学ファイル変換**             | Open Babel            | 110 種類以上の化学ファイル形式の読込・書出し・変換を扱う、オープンな化学ツールキットです。([Open Babel][10])                                                         |
| **ケモインフォマティクス**       | RDKit                 | C++/Python のケモインフォマティクス基盤で、2D/3D 分子操作、記述子、フィンガープリントなどを扱います。BSD ライセンスで提供されています。([GitHub][11])                |
| **デスクトップ分子ビューア基盤** | Avogadro              | 分子編集・可視化向けの自由でオープンソースのツールで、結晶、分子、表面などを扱う候補になります。([Avogadro][12])                                                     |
| **Web 3D 表示**                  | 3Dmol.js / NGL Viewer | WebGL ベースの分子可視化ライブラリです。Web アプリとして Mercury 相当のビューアを構築する場合の候補になります。([3Dmol][13])                                         |
| **オープン結晶構造データ**       | COD                   | CSD の代替データ源として、CC0/public domain の結晶構造データを利用できます。([Qiserver][6])                                                                          |

## 5. 実装仕様としてまとめるなら

オープンソース版の仕様書に落とすなら、名称は Mercury 互換ではなく、たとえば **Open Crystal Structure Viewer / Analyzer** のような独立プロジェクトとして、次のモジュール構成にするのがよいです。

| モジュール               | 必須機能                                                                  |
| ------------------------ | ------------------------------------------------------------------------- |
| **Core Crystal Model**   | 原子、結合、分子、単位格子、空間群、対称操作、ADP、占有率、 disorder 情報 |
| **File I/O**             | CIF/mmCIF/PDB/SHELX/MOL/SDF/MOL2/XYZ の読込・書出し                       |
| **Symmetry Engine**      | 対称等価原子生成、セル拡張、近接分子生成、空間群判定、格子変換            |
| **3D Renderer**          | 分子表示、結晶パッキング、セル表示、ラベル、注釈、測定、スタイル管理      |
| **Interaction Analyzer** | H 結合、短接触、任意接触、距離・角度・ねじれ角、接触ネットワーク          |
| **Crystal Tools**        | Miller 面、最小二乗平面、スライス、熱振動楕円体、多面体、BFDH 形態        |
| **Diffraction Tools**    | PXRD シミュレーション、ピーク表示、実測データ比較                         |
| **Void/Surface Tools**   | 空隙体積、プローブ半径、分子表面、チャネル、pore 解析                     |
| **Editing Tools**        | 原子/結合編集、水素付加、座標変換、セル編集、空間群編集、SMILES 入力      |
| **Data Analysis**        | CSV/TSV、統計量、PCA、相関、散布図、ヒストグラム、3D 表示との同期         |
| **Plugin/API**           | Python API、バッチ処理、外部計算エンジン連携、レポート生成                |
| **Open Knowledge Base**  | COD などから構築する結合長・角度・ねじれ角・相互作用統計                  |

## 6. 注意すべき境界

CCDC Mercury の中核的価値の一部は、CSD という大規模で curated な結晶構造データベースと、その上に構築された知識ベースや統計モデルにあります。公式ページでも Mercury は 130 万件以上の CSD 構造データと組み合わせて利用される製品として説明されています。([CCDC][4])

そのため、オープンソース実装では、まず **可視化・対称性・パッキング・接触解析**を忠実に作り、CSD 依存の高度機能は **オープンデータ由来の別実装**として育てる構成が現実的です。特に Mogul、IsoStar、Hydrogen Bond Propensity、Full Interaction Maps、packing similarity などは、単なる UI 機能ではなく、背後に統計データやモデルが必要になります。([Crystallography Journals Online][2])

[1]: https://www.ccdc.cam.ac.uk/solutions/software/free-mercury/ "Free Crystal Structure Visualization Software  | CCDC"
[2]: https://journals.iucr.org/paper?gj5232= "(IUCr) Mercury 4.0: from visualization to analysis, design and prediction"
[3]: https://support.ccdc.cam.ac.uk/support/solutions/articles/103000306414-which-file-formats-does-mercury-support- " CCDC support: Mercury file formats (input and output) : CCDC Home "
[4]: https://www.ccdc.cam.ac.uk/mercury/ "Crystal Structure Visualization and Analysis Software  | CCDC"
[5]: https://support.ccdc.cam.ac.uk/support/solutions/articles/103000306119-csd-portfolio-software-suites-requirements-and-supported-platforms " Supported platforms for the CSD Portfolio (CCDC software) : CCDC Home "
[6]: https://qiserver.ugr.es/cod/ "Crystallography Open Database"
[7]: https://gemmi.readthedocs.io/en/stable/ "Gemmi 0.7.5 documentation"
[8]: https://cctbx.github.io/ "Computational Crystallography Toolbox — CCTBX Developer documentation"
[9]: https://spglib.readthedocs.io/en/latest/ "Spglib — Spglib v2.6.1.dev113+g12355c77f"
[10]: https://openbabel.github.io/index.html "Open Babel - the chemistry toolbox — Open Babel openbabel-3-2-0 documentation"
[11]: https://github.com/rdkit/rdkit "GitHub - rdkit/rdkit: The official sources for the RDKit library · GitHub"
[12]: https://two.avogadro.cc/index.html?utm_source=chatgpt.com "Avogadro — Avogadro 2.0.0 documentation"
[13]: https://3dmol.csb.pitt.edu/doc/index.html?utm_source=chatgpt.com "Using 3Dmol.js"
