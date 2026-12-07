# Ordene — multiplayer online

O modo local permanece disponível, com as mesmas perguntas, pontuação e rodadas. O modo online usa autenticação anônima e Cloud Firestore do mesmo projeto utilizado pelo CinemaBattle. A coleção é `ordeneRooms`.

## Ativação única no Firebase

1. Abra o projeto Firebase já utilizado pelo CinemaBattle.
2. Em Build > Firestore Database > Rules, acrescente o bloco `match /ordeneRooms/{code}` de `firestore.rules` dentro de `match /databases/{database}/documents`. O arquivo também inclui as regras originais do CinemaBattle; preserve quaisquer outras regras que já estejam publicadas.
3. Clique em Publicar. Não use regras de teste abertas.
4. Authentication > Sign-in method: Anônimo deve estar habilitado (como no CinemaBattle).

## Como jogar

Abra o GitHub Pages, clique em Jogar online, informe seu nome e crie uma sala. Compartilhe o link ou código. Cada convidado abre o link em outro dispositivo, informa o nome e entra. O anfitrião inicia com 2–6 jogadores. A ordem dos turnos, os desafios exclusivos, respostas e o placar são sincronizados. As alterações de ordem antes de confirmar são privadas ao navegador e restauradas ao recarregar. O anfitrião pode avançar após o resultado e encerrar a sala. Sair após o início preserva a vaga para reconexão; o mesmo navegador pode voltar pelo código. Não há cronômetro nem expulsão automática. Se o jogador da vez abandonar durante seu desafio, precisa retornar para a partida prosseguir. O modo é casual: o banco de respostas é distribuído ao navegador e não é antitrapaça competitivo.

## Teste manual

Após publicar regras, use dois navegadores/perfis independentes ou dispositivos (abas comuns compartilham a mesma autenticação). Teste criação, entrada, início, turno, arrastar/setas, confirmação, pontuação, avanço, recarga durante o desafio, reconexão, limite de seis, encerramento e retorno ao jogo local. A coleção é separada de cinemaRooms.
