// Conteúdo inicial dos jogos. No quiz, a resposta é "pergunta|||V ou F|||categoria".

import type { DialogueSeed } from './schema.js';

type Table = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

const PT: Table = {
  curiosidade: {
    ciencia:  ['🔬 A luz do Sol leva cerca de 8 minutos para chegar à Terra.', '🧊 O gelo flutua porque é menos denso que a água líquida.'],
    animais:  ['🐙 Os polvos têm três corações.', '🦒 O pescoço da girafa tem sete vértebras, como o nosso.'],
    geografia: ['🌊 O Oceano Pacífico é o maior oceano da Terra.', '🏜️ A Antártida é considerada o maior deserto do mundo.'],
  },
  forca: {
    animais: ['elefante', 'girafa', 'tartaruga', 'golfinho', 'borboleta', 'pinguim', 'capivara', 'jacaré'],
    frutas:  ['abacaxi', 'melancia', 'morango', 'goiaba', 'maracujá', 'jabuticaba', 'laranja', 'caju'],
    paises:  ['brasil', 'portugal', 'angola', 'argentina', 'canadá', 'japão', 'egito', 'noruega'],
  },
  quiz: {
    question: [
      'A água ferve a 100 °C ao nível do mar.|||V|||ciência',
      'O Sol é um planeta.|||F|||ciência',
      'O coração humano tem quatro câmaras.|||V|||ciência',
      'Os morcegos são aves.|||F|||animais',
      'A baleia-azul é um mamífero.|||V|||animais',
      'As aranhas são insetos.|||F|||animais',
      'Brasília é a capital do Brasil.|||V|||geografia',
      'A capital da Austrália é Sydney.|||F|||geografia',
      'O rio Nilo deságua no Mar Mediterrâneo.|||V|||geografia',
      'Um hexágono tem oito lados.|||F|||matemática',
    ],
  },
  piadas: {
    piada: [
      'Por que o livro de matemática estava triste? Porque tinha muitos problemas.',
      'O que o zero disse para o oito? Que cinto bonito!',
      'Por que o computador foi ao médico? Porque estava com um vírus.',
    ],
    cantada:     ['Você não é Wi-Fi, mas senti uma conexão.', 'Se beleza fosse XP, você já estava no nível máximo.'],
    elogio:      ['Sua presença deixa o grupo melhor.', 'Você tem um jeito ótimo de ajudar os outros.'],
    xingamento:  ['Seu pão com manteiga sempre vai cair virado para baixo!', 'Você é mais lento que internet em dia de chuva!'],
  },
  verdadeoudesafio: {
    verdade: ['Qual foi a última coisa que te fez rir muito?', 'Que música você ouve escondido?', 'Qual talento você gostaria de ter?'],
    desafio: ['Mande um áudio imitando um animal.', 'Elogie a última pessoa que falou no grupo.', 'Escreva a próxima mensagem só com emojis.'],
  },
  jokenpo: {
    win:  ['Você venceu!', 'Essa foi sua!'],
    lose: ['Ganhei essa!', 'Não foi dessa vez.'],
    draw: ['Empate!', 'Pensamos igual!'],
  },
};

const EN: Table = {
  curiosidade: {
    science:   ['🔬 Sunlight takes about 8 minutes to reach Earth.', '🧊 Ice floats because it is less dense than liquid water.'],
    animals:   ['🐙 Octopuses have three hearts.', '🦒 A giraffe’s neck has seven vertebrae, just like ours.'],
    geography: ['🌊 The Pacific is the largest ocean on Earth.', '🏜️ Antarctica is considered the largest desert in the world.'],
  },
  forca: {
    animals:   ['elephant', 'giraffe', 'turtle', 'dolphin', 'butterfly', 'penguin', 'capybara', 'alligator'],
    fruits:    ['pineapple', 'watermelon', 'strawberry', 'guava', 'orange', 'banana', 'cherry', 'mango'],
    countries: ['brazil', 'portugal', 'angola', 'argentina', 'canada', 'japan', 'egypt', 'norway'],
  },
  quiz: {
    question: [
      'Water boils at 100 °C at sea level.|||V|||science',
      'The Sun is a planet.|||F|||science',
      'The human heart has four chambers.|||V|||science',
      'Bats are birds.|||F|||animals',
      'The blue whale is a mammal.|||V|||animals',
      'Spiders are insects.|||F|||animals',
      'Brasília is the capital of Brazil.|||V|||geography',
      'The capital of Australia is Sydney.|||F|||geography',
      'The Nile flows into the Mediterranean Sea.|||V|||geography',
      'A hexagon has eight sides.|||F|||math',
    ],
  },
  piadas: {
    piada:      ['Why was the math book sad? It had too many problems.', 'What did zero say to eight? Nice belt!', 'Why did the computer see a doctor? It had a virus.'],
    cantada:    ['You are not Wi-Fi, but I felt a connection.', 'If charm were XP, you would be at max level.'],
    elogio:     ['The group is better with you in it.', 'You have a great way of helping others.'],
    xingamento: ['May your toast always land butter side down!', 'You are slower than the internet on a rainy day!'],
  },
  verdadeoudesafio: {
    verdade: ['What was the last thing that made you laugh a lot?', 'Which song do you secretly enjoy?', 'Which talent would you like to have?'],
    desafio: ['Send a voice note imitating an animal.', 'Compliment the last person who spoke in the group.', 'Write your next message using only emojis.'],
  },
  jokenpo: {
    win:  ['You win!', 'That one is yours!'],
    lose: ['I win this one!', 'Not this time.'],
    draw: ['It’s a tie!', 'Great minds think alike!'],
  },
};

const rows = (lang: string, table: Table): DialogueSeed[] =>
  Object.entries(table).flatMap(([category, triggers]) =>
    Object.entries(triggers).flatMap(([trigger, responses]) =>
      responses.map((response) => ({
        trigger, response, lang,
        // o comando é registrado no banco como "verdadeoudesia"
        category: category === 'verdadeoudesafio' ? 'verdadeoudesia' : category,
        personality: 'default', weight: 50, source: 'builtin',
      }))));

export const GAME_SEEDS: readonly DialogueSeed[] = Object.freeze([...rows('pt-BR', PT), ...rows('en-US', EN)]);
