/**
 * Source data for the UCL (UEFA Champions League 2026-27) mode: the 36 real league-phase clubs, their pots
 * (from the real 27 August 2026 draw, per Wikipedia's "2026-27 UEFA Champions League") and each club's
 * most likely starting XI.
 *
 * Names, nationalities and shirt numbers come from the clubs' squad tables on Wikipedia (read in December 2026);
 * which eleven start, and every rating, are the author's own judgement of current standing -- never copied from
 * FIFA/EA or any other rated game (CLAUDE.md section 4). A player who is also in the World Cup data keeps that
 * rating (see build-ucl-data.ts), so one person never has two different ratings.
 *
 * Tuple: [name, nation (ISO-3), position, rating, shirt number | 0 when unknown].
 */
import type { Position } from "../src/engine/types.ts";

export type Row = [string, string, Position, number, number];

export interface ClubSource {
  id: string;
  code: string;
  name: string;
  pot: 1 | 2 | 3 | 4;
  xi: Row[];
}

export const UCL_CLUBS: ClubSource[] = [
  // ---------------------------------------------------------------- pot 1
  { id: "psg", code: "PSG", name: "Paris Saint-Germain", pot: 1, xi: [
    ["Lucas Chevalier", "FRA", "GK", 80, 30], ["Achraf Hakimi", "MAR", "RB", 87, 2], ["Marquinhos", "BRA", "CB", 84, 5],
    ["Willian Pacho", "ECU", "CB", 84, 51], ["Nuno Mendes", "POR", "LB", 87, 25], ["João Neves", "POR", "CDM", 85, 87],
    ["Vitinha", "POR", "CM", 87, 17], ["Fabián Ruiz", "ESP", "CM", 83, 8], ["Désiré Doué", "FRA", "RW", 86, 14],
    ["Ousmane Dembélé", "FRA", "ST", 89, 10], ["Khvicha Kvaratskhelia", "GEO", "LW", 86, 7] ] },
  { id: "bayern", code: "BAY", name: "Bayern Munich", pot: 1, xi: [
    ["Manuel Neuer", "GER", "GK", 80, 1], ["Josip Stanišić", "CRO", "RB", 80, 44], ["Dayot Upamecano", "FRA", "CB", 83, 2],
    ["Jonathan Tah", "GER", "CB", 83, 4], ["Alphonso Davies", "CAN", "LB", 82, 19], ["Aleksandar Pavlović", "GER", "CDM", 80, 45],
    ["Joshua Kimmich", "GER", "CM", 86, 6], ["Jamal Musiala", "GER", "CM", 87, 10], ["Michael Olise", "FRA", "RW", 88, 17],
    ["Harry Kane", "ENG", "ST", 90, 9], ["Luis Díaz", "COL", "LW", 86, 14] ] },
  { id: "real-madrid", code: "RMA", name: "Real Madrid", pot: 1, xi: [
    ["Thibaut Courtois", "BEL", "GK", 87, 1], ["Trent Alexander-Arnold", "ENG", "RB", 85, 12], ["Éder Militão", "BRA", "CB", 83, 3],
    ["Dean Huijsen", "ESP", "CB", 84, 4], ["Marc Cucurella", "ESP", "LB", 79, 17], ["Aurélien Tchouaméni", "FRA", "CDM", 84, 14],
    ["Federico Valverde", "URU", "CM", 87, 8], ["Jude Bellingham", "ENG", "CM", 86, 5], ["Bernardo Silva", "POR", "RW", 85, 20],
    ["Kylian Mbappé", "FRA", "ST", 91, 10], ["Vinícius Júnior", "BRA", "LW", 85, 7] ] },
  { id: "liverpool", code: "LIV", name: "Liverpool", pot: 1, xi: [
    ["Alisson Becker", "BRA", "GK", 85, 1], ["Jeremie Frimpong", "NED", "RB", 80, 30], ["Virgil van Dijk", "NED", "CB", 85, 4],
    ["Ronald Araújo", "URU", "CB", 83, 33], ["Milos Kerkez", "HUN", "LB", 80, 6], ["Ryan Gravenberch", "NED", "CDM", 84, 38],
    ["Dominik Szoboszlai", "HUN", "CM", 85, 8], ["Florian Wirtz", "GER", "CM", 85, 7], ["Bradley Barcola", "FRA", "RW", 83, 29],
    ["Hugo Ekitike", "FRA", "ST", 84, 22], ["Cody Gakpo", "NED", "LW", 83, 18] ] },
  { id: "inter", code: "INT", name: "Inter Milan", pot: 1, xi: [
    ["Josep Martínez", "ESP", "GK", 76, 1], ["Luis Henrique", "BRA", "RB", 78, 11], ["Manuel Akanji", "SUI", "CB", 82, 25],
    ["Alessandro Bastoni", "ITA", "CB", 86, 95], ["Federico Dimarco", "ITA", "LB", 84, 32], ["Hakan Çalhanoğlu", "TUR", "CDM", 86, 20],
    ["Nicolò Barella", "ITA", "CM", 85, 23], ["Piotr Zieliński", "POL", "CM", 80, 7], ["Curtis Jones", "ENG", "RW", 77, 21],
    ["Lautaro Martínez", "ARG", "ST", 88, 10], ["Marcus Thuram", "FRA", "LW", 84, 9] ] },
  { id: "man-city", code: "MCI", name: "Manchester City", pot: 1, xi: [
    ["Gianluigi Donnarumma", "ITA", "GK", 87, 1], ["Matheus Nunes", "POR", "RB", 80, 27], ["Rúben Dias", "POR", "CB", 86, 3],
    ["Marc Guéhi", "ENG", "CB", 85, 6], ["Joško Gvardiol", "CRO", "LB", 84, 24], ["Mateo Kovačić", "CRO", "CDM", 80, 8],
    ["Enzo Fernández", "ARG", "CM", 80, 17], ["Phil Foden", "ENG", "CM", 85, 47], ["Rayan Cherki", "FRA", "RW", 85, 10],
    ["Erling Haaland", "NOR", "ST", 92, 9], ["Antoine Semenyo", "GHA", "LW", 83, 42] ] },
  { id: "arsenal", code: "ARS", name: "Arsenal", pot: 1, xi: [
    ["David Raya", "ESP", "GK", 86, 1], ["Jurriën Timber", "NED", "RB", 85, 12], ["William Saliba", "FRA", "CB", 88, 2],
    ["Gabriel Magalhães", "BRA", "CB", 87, 6], ["Riccardo Calafiori", "ITA", "LB", 83, 33], ["Martín Zubimendi", "ESP", "CDM", 84, 36],
    ["Declan Rice", "ENG", "CM", 88, 41], ["Martin Ødegaard", "NOR", "CM", 83, 8], ["Bukayo Saka", "ENG", "RW", 89, 7],
    ["Viktor Gyökeres", "SWE", "ST", 83, 14], ["Eberechi Eze", "ENG", "LW", 82, 10] ] },
  { id: "barcelona", code: "BAR", name: "FC Barcelona", pot: 1, xi: [
    ["Joan Garcia", "ESP", "GK", 82, 1], ["Jules Koundé", "FRA", "RB", 85, 23], ["Pau Cubarsí", "ESP", "CB", 85, 5],
    ["Andreas Christensen", "DEN", "CB", 80, 15], ["Alejandro Balde", "ESP", "LB", 82, 3], ["Rodri", "ESP", "CDM", 88, 16],
    ["Pedri", "ESP", "CM", 88, 8], ["Frenkie de Jong", "NED", "CM", 85, 21], ["Lamine Yamal", "ESP", "RW", 90, 10],
    ["Gabriel Jesus", "BRA", "ST", 79, 9], ["Raphinha", "BRA", "LW", 86, 11] ] },
  { id: "atletico", code: "ATM", name: "Atlético Madrid", pot: 1, xi: [
    ["Jan Oblak", "SVN", "GK", 86, 13], ["Marcos Llorente", "ESP", "RB", 82, 14], ["Cristian Romero", "ARG", "CB", 85, 21],
    ["Robin Le Normand", "ESP", "CB", 80, 24], ["Alejandro Grimaldo", "ESP", "LB", 83, 22], ["Pablo Barrios", "ESP", "CDM", 80, 8],
    ["Álex Baena", "ESP", "CM", 83, 10], ["Koke", "ESP", "CM", 78, 6], ["Ademola Lookman", "NGA", "RW", 83, 11],
    ["Julián Álvarez", "ARG", "ST", 87, 19], ["Lee Kang-in", "KOR", "LW", 80, 7] ] },
  // ---------------------------------------------------------------- pot 2
  { id: "dortmund", code: "BVB", name: "Borussia Dortmund", pot: 2, xi: [
    ["Gregor Kobel", "SUI", "GK", 85, 1], ["Julian Ryerson", "NOR", "RB", 78, 26], ["Waldemar Anton", "GER", "CB", 80, 3],
    ["Nico Schlotterbeck", "GER", "CB", 83, 4], ["Ramy Bensebaini", "ALG", "LB", 76, 5], ["Felix Nmecha", "GER", "CDM", 78, 8],
    ["Marcel Sabitzer", "AUT", "CM", 77, 20], ["Jobe Bellingham", "ENG", "CM", 77, 7], ["Maximilian Beier", "GER", "RW", 77, 14],
    ["Serhou Guirassy", "GUI", "ST", 83, 9], ["Ethan Nwaneri", "ENG", "LW", 75, 18] ] },
  { id: "roma", code: "ROM", name: "AS Roma", pot: 2, xi: [
    ["Mile Svilar", "SRB", "GK", 84, 99], ["Wesley", "BRA", "RB", 76, 43], ["Evan Ndicka", "CIV", "CB", 80, 5],
    ["Gianluca Mancini", "ITA", "CB", 79, 23], ["Angeliño", "ESP", "LB", 76, 0], ["Manu Koné", "FRA", "CDM", 81, 17],
    ["Lorenzo Pellegrini", "ITA", "CM", 78, 7], ["Bryan Cristante", "ITA", "CM", 77, 4], ["Matías Soulé", "ARG", "RW", 80, 18],
    ["Donyell Malen", "NED", "ST", 80, 14], ["Paulo Dybala", "ARG", "LW", 79, 21] ] },
  { id: "sporting", code: "SCP", name: "Sporting CP", pot: 2, xi: [
    ["Rui Silva", "POR", "GK", 80, 1], ["Georgios Vagiannidis", "GRE", "RB", 75, 13], ["Gonçalo Inácio", "POR", "CB", 82, 25],
    ["Zeno Debast", "BEL", "CB", 78, 6], ["Nuno Santos", "POR", "LB", 76, 11], ["João Simões", "POR", "CDM", 76, 0],
    ["Daniel Bragança", "POR", "CM", 76, 23], ["Rodrigo Zalazar", "URU", "CM", 74, 17], ["Geny Catamo", "MOZ", "RW", 76, 10],
    ["Luis Suárez", "COL", "ST", 83, 97], ["Pedro Gonçalves", "POR", "LW", 78, 8] ] },
  { id: "aston-villa", code: "AVL", name: "Aston Villa", pot: 2, xi: [
    ["Zion Suzuki", "JPN", "GK", 76, 1], ["Matty Cash", "POL", "RB", 77, 2], ["Pau Torres", "ESP", "CB", 80, 14],
    ["Tyrone Mings", "ENG", "CB", 76, 5], ["Ian Maatsen", "NED", "LB", 78, 22], ["Boubacar Kamara", "FRA", "CDM", 82, 8],
    ["Amadou Onana", "BEL", "CM", 80, 24], ["John McGinn", "SCO", "CM", 78, 7], ["Alejandro Garnacho", "ARG", "RW", 78, 17],
    ["Nicolas Jackson", "SEN", "ST", 76, 11], ["Emiliano Buendía", "ARG", "LW", 76, 10] ] },
  { id: "porto", code: "POR", name: "FC Porto", pot: 2, xi: [
    ["Diogo Costa", "POR", "GK", 85, 99], ["Alberto Costa", "POR", "RB", 74, 20], ["Jakub Kiwior", "POL", "CB", 76, 4],
    ["Nehuén Pérez", "ARG", "CB", 76, 18], ["Zaidu Sanusi", "NGA", "LB", 72, 12], ["Alan Varela", "ARG", "CDM", 78, 22],
    ["Hwang In-beom", "KOR", "CM", 77, 16], ["Gabri Veiga", "ESP", "CM", 76, 10], ["Pepê", "BRA", "RW", 77, 11],
    ["Samu Aghehowa", "ESP", "ST", 80, 9], ["William Gomes", "BRA", "LW", 74, 7] ] },
  { id: "man-united", code: "MUN", name: "Manchester United", pot: 2, xi: [
    ["Senne Lammens", "BEL", "GK", 80, 1], ["Diogo Dalot", "POR", "RB", 79, 2], ["Matthijs de Ligt", "NED", "CB", 81, 4],
    ["Lisandro Martínez", "ARG", "CB", 82, 6], ["Luke Shaw", "ENG", "LB", 79, 23], ["Manuel Ugarte", "URU", "CDM", 77, 25],
    ["Bruno Fernandes", "POR", "CM", 86, 8], ["Kobbie Mainoo", "ENG", "CM", 79, 37], ["Bryan Mbeumo", "CMR", "RW", 82, 19],
    ["Benjamin Šeško", "SVN", "ST", 82, 30], ["Matheus Cunha", "BRA", "LW", 82, 10] ] },
  { id: "club-brugge", code: "BRU", name: "Club Brugge", pot: 2, xi: [
    ["Yann Sommer", "SUI", "GK", 79, 1], ["Hugo Siquet", "BEL", "RB", 72, 41], ["Brandon Mechele", "BEL", "CB", 74, 44],
    ["Joel Ordóñez", "ECU", "CB", 76, 4], ["Matteo Dams", "BEL", "LB", 70, 32], ["Alejandro Granados", "ESP", "CDM", 70, 70],
    ["Hans Vanaken", "BEL", "CM", 77, 20], ["Hugo Vetlesen", "NOR", "CM", 74, 10], ["Carlos Forbs", "POR", "RW", 74, 9],
    ["Nicolò Tresoldi", "GER", "ST", 74, 7], ["Jan Virgili", "ESP", "LW", 72, 11] ] },
  { id: "psv", code: "PSV", name: "PSV Eindhoven", pot: 2, xi: [
    ["Matěj Kovář", "CZE", "GK", 72, 32], ["Sergiño Dest", "USA", "RB", 77, 8], ["Ryan Flamingo", "NED", "CB", 72, 6],
    ["Armando Obispo", "CUW", "CB", 72, 4], ["Mauro Júnior", "BRA", "LB", 76, 17], ["Jerdy Schouten", "NED", "CDM", 76, 22],
    ["Paul Wanner", "AUT", "CM", 77, 10], ["Sven Mijnans", "NED", "CM", 75, 21], ["Dennis Man", "ROU", "RW", 75, 27],
    ["Ricardo Pepi", "USA", "ST", 77, 9], ["Esmir Bajraktarević", "BIH", "LW", 76, 19] ] },
  { id: "betis", code: "BET", name: "Real Betis", pot: 2, xi: [
    ["Álvaro Valles", "ESP", "GK", 76, 1], ["Héctor Bellerín", "ESP", "RB", 74, 2], ["Natan", "BRA", "CB", 77, 4],
    ["Marc Bartra", "ESP", "CB", 75, 5], ["Junior Firpo", "DOM", "LB", 73, 23], ["Marc Roca", "ESP", "CDM", 74, 21],
    ["Giovani Lo Celso", "ARG", "CM", 79, 20], ["Isco", "ESP", "CM", 78, 22], ["Abde Ezzalzouli", "MAR", "RW", 80, 10],
    ["Cucho Hernández", "COL", "ST", 77, 9], ["Antony", "BRA", "LW", 79, 7] ] },
  // ---------------------------------------------------------------- pot 3
  { id: "feyenoord", code: "FEY", name: "Feyenoord", pot: 3, xi: [
    ["Tjark Ernst", "GER", "GK", 72, 1], ["Bart Nieuwkoop", "NED", "RB", 71, 2], ["Thomas Beelen", "NED", "CB", 70, 3],
    ["Tsuyoshi Watanabe", "JPN", "CB", 72, 4], ["Gijs Smal", "NED", "LB", 70, 5], ["Jakub Moder", "POL", "CDM", 72, 7],
    ["Luciano Valente", "NED", "CM", 71, 10], ["Sem Steijn", "NED", "CM", 72, 14], ["Anis Hadj Moussa", "ALG", "RW", 75, 23],
    ["Gaoussou Diarra", "MLI", "ST", 70, 27], ["Gonçalo Borges", "POR", "LW", 72, 11] ] },
  { id: "lille", code: "LIL", name: "Lille", pot: 3, xi: [
    ["Berke Özer", "TUR", "GK", 74, 1], ["Tiago Santos", "POR", "RB", 72, 22], ["Nathan Ngoy", "BEL", "CB", 72, 3],
    ["Alexsandro", "BRA", "CB", 74, 4], ["Romain Perraud", "FRA", "LB", 72, 15], ["Benjamin André", "FRA", "CDM", 76, 21],
    ["Nabil Bentaleb", "ALG", "CM", 72, 6], ["Hákon Haraldsson", "ISL", "CM", 73, 10], ["Osame Sahraoui", "MAR", "RW", 74, 11],
    ["Olivier Giroud", "FRA", "ST", 73, 9], ["Ethan Mbappé", "FRA", "LW", 72, 8] ] },
  { id: "bodo-glimt", code: "BOD", name: "Bodø/Glimt", pot: 3, xi: [
    ["Nikita Haikin", "NOR", "GK", 70, 12], ["Haitam Aleesami", "NOR", "RB", 67, 5], ["Odin Bjørtuft", "NOR", "CB", 70, 4],
    ["Villads Nielsen", "DEN", "CB", 68, 2], ["Isak Dybvik Määttä", "NOR", "LB", 66, 25], ["Patrick Berg", "NOR", "CDM", 72, 7],
    ["Sondre Auklend", "NOR", "CM", 68, 8], ["Ulrik Saltnes", "NOR", "CM", 68, 14], ["Jens Petter Hauge", "NOR", "RW", 72, 10],
    ["Andreas Helmersen", "NOR", "ST", 67, 9], ["Ola Brynhildsen", "NOR", "LW", 69, 17] ] },
  { id: "napoli", code: "NAP", name: "SSC Napoli", pot: 3, xi: [
    ["Vanja Milinković-Savić", "SRB", "GK", 79, 32], ["Giovanni Di Lorenzo", "ITA", "RB", 78, 22], ["Amir Rrahmani", "KOS", "CB", 79, 13],
    ["Alessandro Buongiorno", "ITA", "CB", 82, 4], ["Mathías Olivera", "URU", "LB", 77, 17], ["Stanislav Lobotka", "SVK", "CDM", 82, 68],
    ["Scott McTominay", "SCO", "CM", 83, 8], ["Kevin De Bruyne", "BEL", "CM", 85, 11], ["David Neres", "BRA", "RW", 78, 7],
    ["Rasmus Højlund", "DEN", "ST", 78, 19], ["Noa Lang", "NED", "LW", 79, 70] ] },
  { id: "leipzig", code: "RBL", name: "RB Leipzig", pot: 3, xi: [
    ["Maarten Vandevoordt", "BEL", "GK", 80, 26], ["Ridle Baku", "GER", "RB", 75, 17], ["Castello Lukeba", "FRA", "CB", 82, 23],
    ["Willi Orbán", "HUN", "CB", 75, 4], ["David Raum", "GER", "LB", 78, 22], ["Nicolas Seiwald", "AUT", "CDM", 78, 13],
    ["Christoph Baumgartner", "AUT", "CM", 77, 14], ["Neil El Aynaoui", "MAR", "CM", 77, 21], ["Johan Bakayoko", "BEL", "RW", 76, 11],
    ["Christopher Nkunku", "FRA", "ST", 79, 28], ["Antonio Nusa", "NOR", "LW", 76, 7] ] },
  { id: "villarreal", code: "VIL", name: "Villarreal", pot: 3, xi: [
    ["Luiz Júnior", "BRA", "GK", 74, 1], ["Alex Freeman", "USA", "RB", 72, 3], ["Logan Costa", "CPV", "CB", 76, 2],
    ["Juan Foyth", "ARG", "CB", 77, 8], ["Sergi Cardona", "ESP", "LB", 73, 23], ["Pape Gueye", "SEN", "CDM", 77, 18],
    ["Alberto Moleiro", "ESP", "CM", 80, 10], ["Santi Comesaña", "ESP", "CM", 75, 14], ["Nicolas Pépé", "CIV", "RW", 74, 19],
    ["Georges Mikautadze", "GEO", "ST", 79, 9], ["Gerard Moreno", "ESP", "LW", 75, 7] ] },
  { id: "fenerbahce", code: "FEN", name: "Fenerbahçe", pot: 3, xi: [
    ["Ederson", "BRA", "GK", 84, 31], ["Nélson Semedo", "POR", "RB", 77, 27], ["Milan Škriniar", "SVK", "CB", 80, 37],
    ["Nathan Aké", "NED", "CB", 79, 15], ["Archie Brown", "ENG", "LB", 73, 3], ["N'Golo Kanté", "FRA", "CDM", 80, 91],
    ["Marco Asensio", "ESP", "CM", 79, 10], ["Mattéo Guendouzi", "FRA", "CM", 78, 6], ["Mason Greenwood", "ENG", "RW", 80, 11],
    ["Romelu Lukaku", "BEL", "ST", 83, 9], ["Kerem Aktürkoğlu", "TUR", "LW", 78, 7] ] },
  { id: "shakhtar", code: "SHA", name: "Shakhtar Donetsk", pot: 3, xi: [
    ["Dmytro Riznyk", "UKR", "GK", 72, 31], ["Oleksandr Karavayev", "UKR", "RB", 70, 20], ["Mykola Matviyenko", "UKR", "CB", 72, 22],
    ["Valeriy Bondar", "UKR", "CB", 71, 5], ["Alaa Ghram", "TUN", "LB", 69, 18], ["Marlon Gomes", "BRA", "CDM", 70, 6],
    ["Oleh Ocheretko", "UKR", "CM", 70, 27], ["Newerton", "BRA", "CM", 70, 11], ["Eguinaldo", "BRA", "RW", 74, 7],
    ["Kauã Elias", "BRA", "ST", 72, 9], ["Pedrinho", "BRA", "LW", 73, 10] ] },
  { id: "galatasaray", code: "GAL", name: "Galatasaray", pot: 3, xi: [
    ["Uğurcan Çakır", "TUR", "GK", 78, 1], ["Wilfried Singo", "CIV", "RB", 78, 90], ["Davinson Sánchez", "COL", "CB", 77, 6],
    ["Abdülkerim Bardakcı", "TUR", "CB", 76, 42], ["Eren Elmalı", "TUR", "LB", 76, 17], ["Lucas Torreira", "URU", "CDM", 77, 34],
    ["İlkay Gündoğan", "GER", "CM", 80, 20], ["Gabriel Sara", "BRA", "CM", 78, 8], ["Leroy Sané", "GER", "RW", 82, 10],
    ["Victor Osimhen", "NGA", "ST", 86, 45], ["Rafael Leão", "POR", "LW", 85, 27] ] },
  // ---------------------------------------------------------------- pot 4
  { id: "slavia", code: "SLA", name: "Slavia Prague", pot: 4, xi: [
    ["Ondřej Kolář", "CZE", "GK", 72, 1], ["Štěpán Chaloupek", "CZE", "RB", 69, 2], ["Tomáš Holeš", "CZE", "CB", 74, 3],
    ["David Zima", "CZE", "CB", 72, 4], ["David Jurásek", "CZE", "LB", 70, 39], ["Michal Sadílek", "CZE", "CDM", 72, 23],
    ["Lukáš Provod", "CZE", "CM", 72, 17], ["Oskar Kubiak", "POL", "CM", 66, 8], ["Ivan Schranz", "SVK", "RW", 68, 26],
    ["Mojmír Chytil", "CZE", "ST", 69, 13], ["David Moses", "NGA", "LW", 66, 16] ] },
  { id: "slovan", code: "SLO", name: "Slovan Bratislava", pot: 4, xi: [
    ["Aleksandar Popović", "SRB", "GK", 66, 1], ["Samuel Kozlovský", "SVK", "RB", 64, 2], ["Kevin Wimmer", "AUT", "CB", 66, 6],
    ["Svetozar Marković", "SRB", "CB", 63, 15], ["Kenan Bajrić", "SVN", "LB", 64, 12], ["Artur Gajdoš", "SVK", "CDM", 65, 8],
    ["Leo Hofstädter", "SVK", "CM", 63, 7], ["Danylo Ihnatenko", "UKR", "CM", 64, 77], ["Tigran Barseghyan", "ARM", "RW", 66, 11],
    ["Mykola Kukharevych", "UKR", "ST", 66, 9], ["Nino Marcelli", "SVK", "LW", 64, 10] ] },
  { id: "stuttgart", code: "STU", name: "VfB Stuttgart", pot: 4, xi: [
    ["Fabian Bredlow", "GER", "GK", 70, 1], ["Josha Vagnoman", "GER", "RB", 72, 4], ["Jeff Chabot", "GER", "CB", 75, 24],
    ["Dan-Axel Zagadou", "FRA", "CB", 74, 23], ["Maximilian Mittelstädt", "GER", "LB", 76, 7], ["Angelo Stiller", "GER", "CDM", 80, 6],
    ["Atakan Karazor", "TUR", "CM", 73, 16], ["Bilal El Khannouss", "MAR", "CM", 77, 11], ["Chris Führich", "GER", "RW", 75, 10],
    ["Deniz Undav", "GER", "ST", 80, 26], ["Jamie Leweling", "GER", "LW", 75, 18] ] },
  { id: "aek", code: "AEK", name: "AEK Athens", pot: 4, xi: [
    ["Thomas Strakosha", "ALB", "GK", 71, 1], ["Lazaros Rota", "GRE", "RB", 66, 12], ["Domagoj Vida", "CRO", "CB", 68, 21],
    ["Harold Moukoudi", "CMR", "CB", 68, 2], ["Charalampos Lykogiannis", "GRE", "LB", 68, 22], ["Răzvan Marin", "ROU", "CDM", 70, 18],
    ["Lovro Majer", "CRO", "CM", 73, 14], ["Petros Mantalos", "GRE", "CM", 68, 20], ["João Mário", "POR", "RW", 72, 23],
    ["Luka Jović", "SRB", "ST", 72, 9], ["Oleksandr Zubkov", "UKR", "LW", 70, 10] ] },
  { id: "lask", code: "LAS", name: "LASK", pot: 4, xi: [
    ["Lukas Jungwirth", "AUT", "GK", 66, 1], ["Florian Flecker", "AUT", "RB", 62, 29], ["Andrés Andrade", "PAN", "CB", 68, 16],
    ["Miguel Freckleton", "JAM", "CB", 62, 3], ["George Bello", "USA", "LB", 67, 2], ["Alessandro Schöpf", "AUT", "CDM", 65, 18],
    ["Robert Ljubičić", "CRO", "CM", 68, 10], ["Art Smakaj", "KOS", "CM", 62, 5], ["Samuel Adeniran", "USA", "RW", 63, 7],
    ["Saša Kalajdžić", "AUT", "ST", 67, 14], ["Ramiz Harakaté", "FRA", "LW", 64, 22] ] },
  { id: "como", code: "COM", name: "Como", pot: 4, xi: [
    ["Jean Butez", "FRA", "GK", 74, 1], ["Yan Couto", "BRA", "RB", 73, 27], ["Trevoh Chalobah", "ENG", "CB", 76, 99],
    ["Marc-Oliver Kempf", "GER", "CB", 72, 2], ["Álex Valle", "ESP", "LB", 74, 3], ["Samuele Ricci", "ITA", "CDM", 76, 21],
    ["Nico Paz", "ARG", "CM", 82, 10], ["Luis Milla", "ESP", "CM", 74, 6], ["Assane Diao", "SEN", "RW", 76, 11],
    ["Moise Kean", "ITA", "ST", 78, 90], ["Martin Baturina", "CRO", "LW", 76, 20] ] },
  { id: "lens", code: "LEN", name: "RC Lens", pot: 4, xi: [
    ["Robin Risser", "FRA", "GK", 75, 40], ["Ruben Aguilar", "FRA", "RB", 71, 2], ["Jean-Clair Todibo", "FRA", "CB", 79, 20],
    ["Samson Baidoo", "AUT", "CB", 74, 6], ["Matthieu Udol", "FRA", "LB", 70, 14], ["Amadou Haidara", "MLI", "CDM", 73, 21],
    ["Florian Thauvin", "FRA", "CM", 75, 10], ["Yacine Titraoui", "ALG", "CM", 68, 8], ["Florian Sotoca", "FRA", "RW", 72, 7],
    ["Odsonne Édouard", "FRA", "ST", 74, 11], ["Thorgan Hazard", "BEL", "LW", 71, 9] ] },
  { id: "viking", code: "VIK", name: "Viking FK", pot: 4, xi: [
    ["Arild Østbø", "NOR", "GK", 68, 1], ["Herman Haugen", "NOR", "RB", 63, 2], ["Viljar Vevatne", "NOR", "CB", 66, 3],
    ["Henrik Heggheim", "NOR", "CB", 65, 5], ["Sondre Bjørshol", "NOR", "LB", 62, 18], ["Kristoffer Askildsen", "NOR", "CDM", 69, 7],
    ["Joe Bell", "NZL", "CM", 66, 8], ["Henrik Bjørdal", "NOR", "CM", 63, 16], ["Zlatko Tripić", "NOR", "RW", 66, 10],
    ["Veton Berisha", "NOR", "ST", 66, 14], ["Peter Christiansen", "DEN", "LW", 64, 20] ] },
  { id: "sabah", code: "SAB", name: "Sabah FK", pot: 4, xi: [
    ["Amin Ramazanov", "AZE", "GK", 60, 1], ["Akim Zedadka", "ALG", "RB", 63, 80], ["Aden McCarthy", "RSA", "CB", 60, 4],
    ["Steve Solvet", "GLP", "CB", 60, 3], ["Tymoteusz Puchacz", "POL", "LB", 62, 27], ["Ivan Lepinjica", "CRO", "CDM", 60, 13],
    ["Aleksey Isayev", "AZE", "CM", 59, 10], ["Zinédine Ould Khaled", "FRA", "CM", 60, 22], ["Kaheem Parris", "JAM", "RW", 62, 11],
    ["Carlos Eduardo", "BRA", "ST", 61, 18], ["Umarali Rakhmonaliev", "UZB", "LW", 60, 7] ] },
];
