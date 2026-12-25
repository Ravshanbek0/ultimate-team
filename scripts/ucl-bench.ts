/**
 * The rest of each UCL club's main squad: about seven players per club who are NOT in the starting XI of
 * ucl-source.ts (a backup goalkeeper, two defenders, two midfielders and two forwards, picked for how
 * prominent they are), so a Champions League draft has real choices and a club is more than eleven names.
 *
 * Names, nationalities, shirt numbers and the "who is in the squad" part come from each club's "Current squad"
 * table on English Wikipedia, read on 25 December 2026 (the tables are dated August-November 2026, so a winter-window
 * move may be missing; several tables were only available as a machine-made summary of the page, not verbatim text,
 * so a name or number could be slightly off). The exact position (the table only says DF/MF/FW), who counts as a
 * prominent squad player and every rating are the author's own judgement of current standing -- never copied from
 * FIFA/EA or any other rated game (CLAUDE.md section 4). A player who is also in the World Cup data keeps that
 * rating (see build-ucl-data.ts).
 *
 * Same tuple as ucl-source.ts: [name, nation (FIFA code), position, rating, shirt number | 0 when unknown].
 */
import type { Row } from "./ucl-source.ts";

export const UCL_BENCH: Record<string, Row[]> = {
  psg: [
    ["Matvey Safonov", "RUS", "GK", 80, 39], ["Lucas Hernandez", "FRA", "CB", 81, 21], ["Illia Zabarnyi", "UKR", "CB", 80, 6],
    ["Warren Zaïre-Emery", "FRA", "CM", 83, 33], ["Senny Mayulu", "FRA", "CM", 77, 24], ["Maghnes Akliouche", "FRA", "CAM", 79, 11],
    ["Ferran Torres", "ESP", "ST", 79, 9],
  ],
  bayern: [
    ["Jonas Urbig", "GER", "GK", 77, 40], ["Kim Min-jae", "KOR", "CB", 83, 3], ["Sacha Boey", "FRA", "RB", 76, 23],
    ["Konrad Laimer", "AUT", "CM", 80, 27], ["Tom Bischof", "GER", "CM", 77, 8], ["Lennart Karl", "GER", "CAM", 77, 42],
    ["Serge Gnabry", "GER", "RW", 81, 7],
  ],
  "real-madrid": [
    ["Andriy Lunin", "UKR", "GK", 80, 13], ["Antonio Rüdiger", "GER", "CB", 84, 22], ["Ibrahima Konaté", "FRA", "CB", 83, 16],
    ["Ferland Mendy", "FRA", "LB", 80, 23], ["Eduardo Camavinga", "FRA", "CM", 83, 6], ["Arda Güler", "TUR", "CAM", 83, 15],
    ["Rodrygo", "BRA", "RW", 83, 11],
  ],
  liverpool: [
    ["Giorgi Mamardashvili", "GEO", "GK", 83, 25], ["Joe Gomez", "ENG", "CB", 77, 2], ["Conor Bradley", "NIR", "RB", 79, 12],
    ["Alexis Mac Allister", "ARG", "CM", 82, 10], ["Wataru Endo", "JPN", "CDM", 74, 3], ["Alexander Isak", "SWE", "ST", 85, 9],
    ["Federico Chiesa", "ITA", "RW", 76, 14],
  ],
  inter: [
    ["Ivan Provedel", "ITA", "GK", 76, 49], ["John Stones", "ENG", "CB", 84, 6], ["Benjamin Pavard", "FRA", "CB", 80, 28],
    ["Henrikh Mkhitaryan", "ARM", "CM", 79, 22], ["Petar Sučić", "CRO", "CM", 76, 8], ["Pio Esposito", "ITA", "ST", 77, 94],
    ["Ange-Yoan Bonny", "CIV", "ST", 75, 14],
  ],
  "man-city": [
    ["Gerónimo Rulli", "ARG", "GK", 77, 28], ["Abdukodir Khusanov", "UZB", "CB", 79, 45], ["Rayan Aït-Nouri", "ALG", "LB", 79, 21],
    ["Nico O'Reilly", "ENG", "CM", 80, 33], ["Elliot Anderson", "ENG", "CM", 79, 5], ["Jérémy Doku", "BEL", "LW", 83, 11],
    ["Iliman Ndiaye", "SEN", "RW", 79, 7],
  ],
  arsenal: [
    ["Kepa Arrizabalaga", "ESP", "GK", 76, 13], ["Ben White", "ENG", "RB", 80, 4], ["Piero Hincapié", "ECU", "CB", 79, 5],
    ["Mikel Merino", "ESP", "CM", 81, 23], ["Bruno Guimarães", "BRA", "CM", 82, 39], ["Kai Havertz", "GER", "ST", 82, 29],
    ["Noni Madueke", "ENG", "RW", 79, 20],
  ],
  barcelona: [
    ["Wojciech Szczęsny", "POL", "GK", 78, 13], ["João Cancelo", "POR", "RB", 84, 2], ["Gerard Martín", "ESP", "LB", 74, 18],
    ["Gavi", "ESP", "CM", 80, 6], ["Fermín López", "ESP", "CM", 80, 7], ["Dani Olmo", "ESP", "CAM", 83, 20],
    ["Anthony Gordon", "ENG", "LW", 81, 17],
  ],
  atletico: [
    ["Juan Musso", "ARG", "GK", 77, 1], ["Dávid Hancko", "SVK", "CB", 77, 17], ["Morten Hjulmand", "DEN", "CDM", 78, 23],
    ["Johnny Cardoso", "USA", "CM", 78, 5], ["Giuliano Simeone", "ARG", "RW", 77, 20], ["Alexander Sørloth", "NOR", "ST", 78, 9],
    ["Jonathan David", "CAN", "ST", 80, 15],
  ],
  dortmund: [
    ["Alexander Meyer", "GER", "GK", 76, 33], ["Filippo Mané", "ITA", "CB", 72, 39], ["Daniel Svensson", "SWE", "LB", 74, 24],
    ["Emre Can", "GER", "CDM", 77, 23], ["Joey Veerman", "NED", "CM", 75, 25], ["Konstantinos Karetsas", "GRE", "CAM", 74, 19],
    ["Fábio Silva", "POR", "ST", 74, 21],
  ],
  roma: [
    ["Pierluigi Gollini", "ITA", "GK", 72, 95], ["Mario Hermoso", "ESP", "CB", 76, 22], ["Konstantinos Koulierakis", "GRE", "CB", 74, 3],
    ["Nahuel Molina", "ARG", "RB", 75, 20], ["Marten de Roon", "NED", "CDM", 75, 15], ["Niccolò Pisilli", "ITA", "CM", 73, 61],
    ["Santiago Castro", "ARG", "ST", 75, 9],
  ],
  sporting: [
    ["Diego Callai", "BRA", "GK", 70, 41], ["Eduardo Quaresma", "POR", "CB", 75, 72], ["Iván Fresneda", "ESP", "RB", 73, 22],
    ["Sergi Altimira", "ESP", "CM", 72, 5], ["Maximiliano Araújo", "URU", "LW", 76, 20], ["Fotis Ioannidis", "GRE", "ST", 75, 7],
    ["Nestory Irankunda", "AUS", "RW", 72, 19],
  ],
  "aston-villa": [
    ["Marco Bizot", "NED", "GK", 78, 40], ["Victor Lindelöf", "SWE", "CB", 78, 3], ["Aaron Wan-Bissaka", "COD", "RB", 76, 29],
    ["Leon Goretzka", "GER", "CM", 80, 27], ["João Gomes", "BRA", "CDM", 78, 35], ["Ross Barkley", "ENG", "CM", 74, 6],
    ["Tammy Abraham", "ENG", "ST", 76, 18],
  ],
  porto: [
    ["Cláudio Ramos", "POR", "GK", 73, 14], ["Jan Bednarek", "POL", "CB", 75, 5], ["Chris Smalling", "ENG", "CB", 74, 6],
    ["Victor Froholdt", "DEN", "CM", 75, 8], ["Seko Fofana", "CIV", "CM", 76, 42], ["Santiago Giménez", "MEX", "ST", 79, 29],
    ["Oskar Pietuszewski", "POL", "RW", 74, 77],
  ],
  "man-united": [
    ["Karl Darlow", "WAL", "GK", 70, 12], ["Harry Maguire", "ENG", "CB", 78, 5], ["Leny Yoro", "FRA", "CB", 79, 15],
    ["Youri Tielemans", "BEL", "CM", 78, 18], ["Carlos Baleba", "CMR", "CDM", 77, 20], ["Amad Diallo", "CIV", "RW", 80, 16],
    ["Marcus Rashford", "ENG", "LW", 80, 9],
  ],
  "club-brugge": [
    ["Nordin Jackers", "BEL", "GK", 69, 29], ["Lee Han-beom", "KOR", "CB", 72, 3], ["Samba Coulibaly", "FRA", "CB", 68, 54],
    ["Freddie Potts", "ENG", "CM", 70, 8], ["Cheveyo Tsawa", "SUI", "CM", 70, 16], ["Romeo Vermant", "BEL", "ST", 72, 17],
    ["Wisdom Mike", "GER", "RW", 70, 27],
  ],
  psv: [
    ["Nick Olij", "NED", "GK", 72, 1], ["Yarek Gasiorowski", "ESP", "CB", 72, 3], ["Lutsharel Geertruida", "NED", "RB", 80, 2],
    ["Ivan Perišić", "CRO", "CM", 75, 5], ["Filip Kostić", "SRB", "LB", 74, 18], ["Guus Til", "NED", "CM", 74, 20],
    ["Alassane Pléa", "FRA", "ST", 74, 14],
  ],
  betis: [
    ["Diego Conde", "ESP", "GK", 74, 13], ["Diego Llorente", "ESP", "CB", 74, 3], ["Fran García", "ESP", "LB", 73, 11],
    ["Pablo Fornals", "ESP", "CM", 76, 8], ["Dani Ceballos", "ESP", "CM", 76, 25], ["Álvaro Fidalgo", "MEX", "CAM", 75, 15],
    ["Troy Parrott", "IRL", "ST", 74, 19],
  ],
  feyenoord: [
    ["Florian Kastenmeier", "GER", "GK", 70, 33], ["Jerry St. Juste", "NED", "CB", 72, 6], ["Givairo Read", "NED", "RB", 71, 26],
    ["Oussama Targhalline", "MAR", "CDM", 72, 28], ["Gjivai Zechiël", "NED", "CM", 68, 8], ["Reiss Nelson", "ENG", "RW", 73, 17],
    ["Nacho Ferri", "ESP", "ST", 70, 19],
  ],
  lille: [
    ["Orlando Gill", "PAR", "GK", 72, 12], ["Tanguy Nianzou", "FRA", "CB", 74, 23], ["Calvin Verdonk", "IDN", "LB", 72, 24],
    ["Maurits Kjærgaard", "DEN", "CM", 70, 14], ["Gaëtan Perrin", "FRA", "LW", 70, 28], ["Ayase Ueda", "JPN", "ST", 74, 18],
    ["Hamza Igamane", "MAR", "RW", 72, 29],
  ],
  "bodo-glimt": [
    ["Julian Faye Lund", "NOR", "GK", 68, 1], ["Jostein Gundersen", "NOR", "CB", 66, 6], ["Fredrik André Bjørkan", "NOR", "LB", 65, 15],
    ["Håkon Evjen", "NOR", "CAM", 70, 26], ["Joshua Kitolano", "NOR", "CM", 66, 16], ["Ole Didrik Blomberg", "NOR", "ST", 68, 11],
    ["Joel Mvuka", "NOR", "LW", 65, 22],
  ],
  napoli: [
    ["Alex Meret", "ITA", "GK", 78, 1], ["Sam Beukema", "NED", "CB", 77, 31], ["Leonardo Spinazzola", "ITA", "LB", 74, 37],
    ["Frank Anguissa", "CMR", "CM", 79, 99], ["Billy Gilmour", "SCO", "CM", 76, 6], ["Matteo Politano", "ITA", "RW", 77, 21],
    ["Lorenzo Lucca", "ITA", "ST", 74, 20],
  ],
  leipzig: [
    ["Ørjan Nyland", "NOR", "GK", 72, 1], ["Maxime Estève", "FRA", "CB", 73, 3], ["Benjamin Henrichs", "GER", "RB", 74, 39],
    ["Brajan Gruda", "GER", "CAM", 76, 10], ["Ezechiel Banzuzi", "COD", "CM", 73, 6], ["Rocco Reitz", "GER", "CM", 72, 20],
    ["Marc Guiu", "ESP", "ST", 72, 9],
  ],
  villarreal: [
    ["Péter Gulácsi", "HUN", "GK", 74, 25], ["Renato Veiga", "POR", "CB", 76, 12], ["Santiago Mouriño", "URU", "CB", 72, 15],
    ["Ayoze Pérez", "ESP", "CAM", 74, 22], ["Tajon Buchanan", "CAN", "RW", 73, 17], ["Ilias Akhomach", "MAR", "LW", 72, 11],
    ["Tani Oluwaseyi", "CAN", "ST", 70, 21],
  ],
  fenerbahce: [
    ["Mert Günok", "TUR", "GK", 73, 34], ["Mert Müldür", "TUR", "RB", 70, 18], ["Jayden Oosterwolde", "NED", "LB", 74, 24],
    ["İsmail Yüksek", "TUR", "CDM", 74, 5], ["İrfan Kahveci", "TUR", "CAM", 72, 17], ["Vedat Muriqi", "KOS", "ST", 76, 19],
    ["Dorgeles Nene", "MLI", "RW", 72, 45],
  ],
  shakhtar: [
    ["Kiril Fesyun", "UKR", "GK", 68, 23], ["Marlon Santos", "BRA", "CB", 70, 4], ["Alan Matturro", "URU", "CB", 68, 28],
    ["Isaque", "BRA", "CM", 69, 14], ["Dmytro Kryskiv", "UKR", "CM", 68, 8], ["Lassina Traoré", "BFA", "ST", 72, 2],
    ["Alisson Santos", "BRA", "LW", 70, 30],
  ],
  galatasaray: [
    ["Günay Güvenç", "TUR", "GK", 68, 19], ["Chadaille Bitshiabu", "FRA", "CB", 72, 3], ["Ismail Jakobs", "SEN", "LB", 75, 4],
    ["Mario Lemina", "GAB", "CM", 74, 99], ["Lesley Ugochukwu", "FRA", "CDM", 72, 18], ["Yunus Akgün", "TUR", "RW", 76, 11],
    ["Deniz Gül", "TUR", "ST", 68, 21],
  ],
  slavia: [
    ["Jakub Markovič", "CZE", "GK", 66, 35], ["Igoh Ogbu", "NGA", "CB", 72, 5], ["Ange N'Guessan", "FRA", "CB", 68, 6],
    ["Toumani Diakité", "CIV", "CM", 70, 22], ["Danijel Šturm", "SVN", "CM", 67, 10], ["Adonija Ouanda", "CAN", "RW", 66, 18],
    ["Emmanuel Ayaosi", "NGA", "ST", 66, 20],
  ],
  slovan: [
    ["Matúš Macík", "SVK", "GK", 60, 44], ["Jurij Medveděv", "CZE", "CB", 61, 17], ["César Blackman", "PAN", "CB", 61, 28],
    ["Peter Pokorný", "SVK", "CM", 63, 3], ["Rahim Ibrahim", "GHA", "CM", 63, 5], ["Andraž Šporar", "SVN", "ST", 66, 99],
    ["Alasana Yirajang", "GAM", "LW", 62, 14],
  ],
  stuttgart: [
    ["Marius Funk", "GER", "GK", 66, 33], ["Ramon Hendriks", "NED", "CB", 73, 3], ["Lorenz Assignon", "FRA", "RB", 70, 22],
    ["Grischa Prömel", "GER", "CM", 73, 21], ["Justin Diehl", "GER", "LW", 72, 31], ["Tiago Tomás", "POR", "RW", 72, 8],
    ["Ermedin Demirović", "BIH", "ST", 77, 9],
  ],
  aek: [
    ["Alberto Brignoli", "ITA", "GK", 68, 91], ["Filipe Relvas", "POR", "CB", 68, 44], ["Stavros Pilios", "ALB", "CB", 65, 3],
    ["Kaan Kairinen", "FIN", "CM", 72, 6], ["Mijat Gaćinović", "SRB", "CAM", 72, 8], ["Dereck Kutesa", "SUI", "RW", 72, 7],
    ["Barnabás Varga", "HUN", "ST", 73, 19],
  ],
  lask: [
    ["Tobias Schützenauer", "AUT", "GK", 60, 33], ["Xavier Mbuyamba", "NED", "CB", 62, 4], ["Yvan Dibango", "CMR", "CB", 62, 25],
    ["Sascha Horvath", "AUT", "CM", 63, 30], ["Melayro Bogarde", "SUR", "CM", 62, 6], ["Moses Usor", "NGA", "ST", 64, 8],
    ["Filip Perović", "MNE", "LW", 60, 37],
  ],
  como: [
    ["Robert Sánchez", "ESP", "GK", 76, 97], ["Jacobo Ramón", "ESP", "CB", 70, 4], ["Ivan Smolčić", "CRO", "LB", 68, 28],
    ["Máximo Perrone", "ARG", "CM", 73, 5], ["Maxence Caqueret", "FRA", "CM", 73, 8], ["Jesús Rodríguez", "ESP", "RW", 72, 17],
    ["Anastasios Douvikas", "GRE", "ST", 72, 9],
  ],
  lens: [
    ["Régis Gurtner", "FRA", "GK", 70, 1], ["Maik Nawrocki", "POL", "CB", 70, 3], ["Jonathan Gradit", "FRA", "CB", 70, 24],
    ["Michaël Cuisance", "FRA", "CM", 68, 27], ["Andrija Bulatović", "MNE", "CM", 66, 5], ["Franjo Ivanović", "CRO", "ST", 72, 29],
    ["Abdallah Sima", "SEN", "RW", 70, 19],
  ],
  viking: [
    ["Ľubomír Belko", "SVK", "GK", 64, 30], ["Martin Ove Roseth", "NOR", "CB", 64, 4], ["Gianni Stensness", "AUS", "CB", 62, 6],
    ["Anders Bærtelsen", "DEN", "LB", 63, 21], ["Romano Postema", "NED", "RW", 65, 11], ["Erik Botheim", "NOR", "ST", 66, 22],
    ["Nicholas D'Agostino", "AUS", "ST", 64, 9],
  ],
  sabah: [
    ["Stas Pokatilov", "KAZ", "GK", 59, 92], ["Rahman Dashdamirov", "AZE", "CB", 58, 5], ["Erivaldo Almeida", "BRA", "CB", 59, 33],
    ["Du Queiroz", "BRA", "CM", 60, 37], ["Rodrigo Fernandes", "POR", "CM", 60, 88], ["Christian Nwachukwu", "NGA", "ST", 60, 8],
    ["Younes Lachaab", "FRA", "RW", 61, 23],
  ],
};
