/**
 * ╔══════════════════════════════════════════════════╗
 * ║       STORM SALES BOT — Bot de Vendas Discord    ║
 * ║         Inspirado no Storm Applications          ║
 * ╚══════════════════════════════════════════════════╝
 * 
 * Comandos:
 *  /loja            — Painel principal da loja
 *  /produto add     — Adicionar produto
 *  /produto listar  — Listar produtos
 *  /produto editar  — Editar produto
 *  /produto remover — Remover produto
 *  /carrinho add    — Adicionar ao carrinho
 *  /carrinho ver    — Ver carrinho
 *  /carrinho limpar — Limpar carrinho
 *  /comprar         — Finalizar compra
 *  /avaliacao       — Deixar avaliação
 *  /avaliacoes      — Ver avaliações
 *  /pedido status   — Ver status do pedido
 *  /pedido entregar — Entregar produto (ADM)
 *  /painel          — Painel administrativo
 *  /config          — Configurar bot
 */

require('dotenv').config();
const { Client, GatewayIntentBits, SlashCommandBuilder, EmbedBuilder,
  ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
  ModalBuilder, TextInputBuilder, TextInputStyle, PermissionFlagsBits,
  REST, Routes } = require('discord.js');

// ─── Banco de Dados em Memória (substitua por SQLite/MongoDB em produção) ───
const DB = {
  produtos: new Map(),
  carrinhos: new Map(),
  pedidos: new Map(),
  avaliacoes: [],
  config: {
    moeda: 'BRL',
    simbolo: 'R$',
    adminRole: null,
    logChannel: null,
    categorias: ['Digital', 'Físico', 'Serviço', 'Assinatura'],
    corEmbed: '#5865F2',
    nomeLoja: 'Storm Shop',
    banner: null,
  },
  contadores: { produto: 1, pedido: 1000 }
};

// ─── Cliente Discord ───────────────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
  ]
});

// ─── Helpers ───────────────────────────────────────────────────────────────
const fmt = (valor) => `${DB.config.simbolo} ${Number(valor).toFixed(2)}`;
const gerarId = (tipo) => {
  if (tipo === 'produto') return `PROD-${String(DB.contadores.produto++).padStart(4, '0')}`;
  if (tipo === 'pedido')  return `PED-${String(DB.contadores.pedido++).padStart(5, '0')}`;
};

function embedBase(titulo, cor) {
  return new EmbedBuilder()
    .setColor(cor || DB.config.corEmbed)
    .setTitle(titulo)
    .setFooter({ text: `${DB.config.nomeLoja} • Storm Sales Bot` })
    .setTimestamp();
}

function isAdmin(member) {
  return member.permissions.has(PermissionFlagsBits.Administrator) ||
    (DB.config.adminRole && member.roles.cache.has(DB.config.adminRole));
}

// ─── Embeds Prontos ────────────────────────────────────────────────────────
function embedProduto(prod) {
  const embed = embedBase(`🏷️ ${prod.nome}`)
    .setDescription(prod.descricao || '*Sem descrição*')
    .addFields(
      { name: '💰 Preço', value: fmt(prod.preco), inline: true },
      { name: '📦 Estoque', value: prod.estoque === -1 ? '∞ Ilimitado' : String(prod.estoque), inline: true },
      { name: '🏷️ Categoria', value: prod.categoria || 'Geral', inline: true },
      { name: '🆔 ID', value: `\`${prod.id}\``, inline: true },
      { name: '📊 Vendas', value: String(prod.vendas || 0), inline: true },
      { name: '📌 Status', value: prod.ativo ? '✅ Ativo' : '❌ Inativo', inline: true }
    );
  if (prod.imagem) embed.setThumbnail(prod.imagem);
  return embed;
}

function embedCarrinho(userId) {
  const carrinho = DB.carrinhos.get(userId) || [];
  if (!carrinho.length) {
    return embedBase('🛒 Carrinho Vazio', '#FF6B6B')
      .setDescription('Seu carrinho está vazio!\nUse `/carrinho add` para adicionar produtos.');
  }
  let total = 0;
  const itens = carrinho.map(item => {
    const subtotal = item.preco * item.quantidade;
    total += subtotal;
    return `> **${item.nome}**\n> ${item.quantidade}x ${fmt(item.preco)} = ${fmt(subtotal)}`;
  }).join('\n\n');
  return embedBase('🛒 Seu Carrinho')
    .setDescription(itens)
    .addFields({ name: '💰 Total', value: `**${fmt(total)}**` });
}

// ─── Registro de Slash Commands ────────────────────────────────────────────
const commands = [
  // LOJA
  new SlashCommandBuilder().setName('loja').setDescription('🏪 Ver painel da loja'),

  // PRODUTO
  new SlashCommandBuilder().setName('produto').setDescription('🏷️ Gerenciar produtos')
    .addSubcommand(s => s.setName('add').setDescription('Adicionar novo produto')
      .addStringOption(o => o.setName('nome').setDescription('Nome do produto').setRequired(true))
      .addNumberOption(o => o.setName('preco').setDescription('Preço').setRequired(true))
      .addStringOption(o => o.setName('descricao').setDescription('Descrição do produto'))
      .addIntegerOption(o => o.setName('estoque').setDescription('Estoque (-1 = ilimitado)'))
      .addStringOption(o => o.setName('categoria').setDescription('Categoria').addChoices(
        { name: 'Digital', value: 'Digital' },
        { name: 'Físico', value: 'Físico' },
        { name: 'Serviço', value: 'Serviço' },
        { name: 'Assinatura', value: 'Assinatura' }
      ))
      .addStringOption(o => o.setName('imagem').setDescription('URL da imagem'))
      .addStringOption(o => o.setName('entrega').setDescription('Conteúdo de entrega (produto digital)'))
    )
    .addSubcommand(s => s.setName('listar').setDescription('Listar todos os produtos')
      .addStringOption(o => o.setName('categoria').setDescription('Filtrar por categoria'))
    )
    .addSubcommand(s => s.setName('ver').setDescription('Ver detalhes de um produto')
      .addStringOption(o => o.setName('id').setDescription('ID do produto').setRequired(true))
    )
    .addSubcommand(s => s.setName('editar').setDescription('Editar produto')
      .addStringOption(o => o.setName('id').setDescription('ID do produto').setRequired(true))
      .addStringOption(o => o.setName('campo').setDescription('Campo').setRequired(true).addChoices(
        { name: 'Nome', value: 'nome' },
        { name: 'Preço', value: 'preco' },
        { name: 'Estoque', value: 'estoque' },
        { name: 'Descrição', value: 'descricao' },
        { name: 'Status', value: 'ativo' },
        { name: 'Imagem', value: 'imagem' },
        { name: 'Entrega', value: 'entrega' }
      ))
      .addStringOption(o => o.setName('valor').setDescription('Novo valor').setRequired(true))
    )
    .addSubcommand(s => s.setName('remover').setDescription('Remover produto')
      .addStringOption(o => o.setName('id').setDescription('ID do produto').setRequired(true))
    ),

  // CARRINHO
  new SlashCommandBuilder().setName('carrinho').setDescription('🛒 Gerenciar carrinho')
    .addSubcommand(s => s.setName('add').setDescription('Adicionar produto ao carrinho')
      .addStringOption(o => o.setName('id').setDescription('ID do produto').setRequired(true))
      .addIntegerOption(o => o.setName('quantidade').setDescription('Quantidade').setMinValue(1))
    )
    .addSubcommand(s => s.setName('ver').setDescription('Ver seu carrinho'))
    .addSubcommand(s => s.setName('remover').setDescription('Remover item do carrinho')
      .addStringOption(o => o.setName('id').setDescription('ID do produto').setRequired(true))
    )
    .addSubcommand(s => s.setName('limpar').setDescription('Limpar todo o carrinho')),

  // COMPRAR
  new SlashCommandBuilder().setName('comprar').setDescription('💳 Finalizar compra')
    .addStringOption(o => o.setName('metodo').setDescription('Método de pagamento').setRequired(true).addChoices(
      { name: '💰 PIX', value: 'pix' },
      { name: '💳 Cartão', value: 'cartao' },
      { name: '🪙 Cripto', value: 'cripto' },
      { name: '🎁 Cupom', value: 'cupom' }
    )),

  // PEDIDO
  new SlashCommandBuilder().setName('pedido').setDescription('📦 Gerenciar pedidos')
    .addSubcommand(s => s.setName('status').setDescription('Ver status do pedido')
      .addStringOption(o => o.setName('id').setDescription('ID do pedido').setRequired(true))
    )
    .addSubcommand(s => s.setName('listar').setDescription('Listar meus pedidos'))
    .addSubcommand(s => s.setName('entregar').setDescription('[ADM] Entregar pedido')
      .addStringOption(o => o.setName('id').setDescription('ID do pedido').setRequired(true))
      .addStringOption(o => o.setName('conteudo').setDescription('Conteúdo da entrega'))
    )
    .addSubcommand(s => s.setName('cancelar').setDescription('[ADM] Cancelar pedido')
      .addStringOption(o => o.setName('id').setDescription('ID do pedido').setRequired(true))
      .addStringOption(o => o.setName('motivo').setDescription('Motivo do cancelamento'))
    ),

  // AVALIAÇÃO
  new SlashCommandBuilder().setName('avaliacao').setDescription('⭐ Deixar avaliação')
    .addStringOption(o => o.setName('pedido').setDescription('ID do pedido').setRequired(true))
    .addIntegerOption(o => o.setName('nota').setDescription('Nota de 1 a 5').setRequired(true).setMinValue(1).setMaxValue(5))
    .addStringOption(o => o.setName('comentario').setDescription('Comentário')),

  new SlashCommandBuilder().setName('avaliacoes').setDescription('⭐ Ver avaliações da loja'),

  // PAINEL ADMIN
  new SlashCommandBuilder().setName('painel').setDescription('⚙️ Painel administrativo'),

  // CONFIG
  new SlashCommandBuilder().setName('config').setDescription('🔧 Configurar o bot')
    .addSubcommand(s => s.setName('loja').setDescription('Configurar nome da loja')
      .addStringOption(o => o.setName('nome').setDescription('Nome da loja').setRequired(true))
    )
    .addSubcommand(s => s.setName('cor').setDescription('Cor dos embeds')
      .addStringOption(o => o.setName('hex').setDescription('Cor em HEX (ex: #FF0000)').setRequired(true))
    )
    .addSubcommand(s => s.setName('adminrole').setDescription('Cargo de administrador')
      .addRoleOption(o => o.setName('cargo').setDescription('Cargo admin').setRequired(true))
    )
    .addSubcommand(s => s.setName('logchannel').setDescription('Canal de logs')
      .addChannelOption(o => o.setName('canal').setDescription('Canal').setRequired(true))
    )
    .addSubcommand(s => s.setName('ver').setDescription('Ver configurações atuais')),
].map(c => c.toJSON());

// ─── Handler Principal de Interactions ────────────────────────────────────
client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      await handleCommand(interaction);
    } else if (interaction.isButton()) {
      await handleButton(interaction);
    } else if (interaction.isStringSelectMenu()) {
      await handleSelect(interaction);
    } else if (interaction.isModalSubmit()) {
      await handleModal(interaction);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    const msg = { content: '❌ Ocorreu um erro. Tente novamente.', ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(msg).catch(() => {});
    } else {
      await interaction.reply(msg).catch(() => {});
    }
  }
});

// ─── Handlers de Comando ───────────────────────────────────────────────────
async function handleCommand(i) {
  const cmd = i.commandName;
  const sub = i.options.getSubcommand(false);

  // /loja
  if (cmd === 'loja') {
    const prods = [...DB.produtos.values()].filter(p => p.ativo);
    const embed = embedBase(`🏪 ${DB.config.nomeLoja}`)
      .setDescription(`Bem-vindo à nossa loja!\nTemos **${prods.length}** produtos disponíveis.`)
      .addFields(
        { name: '📦 Produtos', value: String(prods.length), inline: true },
        { name: '⭐ Avaliações', value: String(DB.avaliacoes.length), inline: true },
        { name: '📋 Pedidos', value: String(DB.pedidos.size), inline: true }
      );

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ver_produtos').setLabel('Ver Produtos').setEmoji('📦').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('ver_carrinho').setLabel('Meu Carrinho').setEmoji('🛒').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ver_pedidos').setLabel('Meus Pedidos').setEmoji('📋').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('ver_avaliacoes').setLabel('Avaliações').setEmoji('⭐').setStyle(ButtonStyle.Secondary)
    );

    return i.reply({ embeds: [embed], components: [row] });
  }

  // /produto
  if (cmd === 'produto') {
    if (!isAdmin(i.member) && ['add', 'editar', 'remover'].includes(sub)) {
      return i.reply({ content: '❌ Sem permissão.', ephemeral: true });
    }

    if (sub === 'add') {
      const id = gerarId('produto');
      const prod = {
        id, nome: i.options.getString('nome'),
        preco: i.options.getNumber('preco'),
        descricao: i.options.getString('descricao') || '',
        estoque: i.options.getInteger('estoque') ?? -1,
        categoria: i.options.getString('categoria') || 'Digital',
        imagem: i.options.getString('imagem') || null,
        entrega: i.options.getString('entrega') || null,
        ativo: true, vendas: 0, criadoEm: new Date()
      };
      DB.produtos.set(id, prod);
      const embed = embedProduto(prod).setColor('#00FF7F').setTitle(`✅ Produto Criado: ${prod.nome}`);
      return i.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'listar') {
      const cat = i.options.getString('categoria');
      let prods = [...DB.produtos.values()];
      if (cat) prods = prods.filter(p => p.categoria === cat);
      if (!prods.length) return i.reply({ content: '📭 Nenhum produto encontrado.', ephemeral: true });

      const desc = prods.map(p =>
        `**\`${p.id}\`** ${p.ativo ? '✅' : '❌'} **${p.nome}**\n` +
        `> 💰 ${fmt(p.preco)} | 📦 ${p.estoque === -1 ? '∞' : p.estoque} | 🏷️ ${p.categoria}`
      ).join('\n\n');

      const embed = embedBase(`📦 Produtos (${prods.length})`).setDescription(desc);

      const row = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId('selecionar_produto').setPlaceholder('Selecionar produto...')
          .addOptions(prods.slice(0, 25).map(p => ({
            label: p.nome.substring(0, 25), value: p.id,
            description: `${fmt(p.preco)} | ${p.categoria}`, emoji: p.ativo ? '✅' : '❌'
          })))
      );

      return i.reply({ embeds: [embed], components: [row] });
    }

    if (sub === 'ver') {
      const id = i.options.getString('id');
      const prod = DB.produtos.get(id);
      if (!prod) return i.reply({ content: `❌ Produto \`${id}\` não encontrado.`, ephemeral: true });

      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`comprar_direto_${id}`).setLabel('Comprar').setEmoji('💳').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`add_carrinho_${id}`).setLabel('Adicionar ao Carrinho').setEmoji('🛒').setStyle(ButtonStyle.Primary)
      );

      return i.reply({ embeds: [embedProduto(prod)], components: [row] });
    }

    if (sub === 'editar') {
      const id = i.options.getString('id');
      const campo = i.options.getString('campo');
      const valor = i.options.getString('valor');
      const prod = DB.produtos.get(id);
      if (!prod) return i.reply({ content: `❌ Produto \`${id}\` não encontrado.`, ephemeral: true });

      if (campo === 'preco') prod.preco = parseFloat(valor);
      else if (campo === 'estoque') prod.estoque = parseInt(valor);
      else if (campo === 'ativo') prod.ativo = valor === 'true';
      else prod[campo] = valor;

      DB.produtos.set(id, prod);
      return i.reply({ content: `✅ Produto **${prod.nome}** atualizado: \`${campo}\` → \`${valor}\``, ephemeral: true });
    }

    if (sub === 'remover') {
      const id = i.options.getString('id');
      if (!DB.produtos.has(id)) return i.reply({ content: `❌ Produto \`${id}\` não encontrado.`, ephemeral: true });
      const nome = DB.produtos.get(id).nome;
      DB.produtos.delete(id);
      return i.reply({ content: `🗑️ Produto **${nome}** removido.`, ephemeral: true });
    }
  }

  // /carrinho
  if (cmd === 'carrinho') {
    const userId = i.user.id;

    if (sub === 'add') {
      const id = i.options.getString('id');
      const qty = i.options.getInteger('quantidade') || 1;
      const prod = DB.produtos.get(id);
      if (!prod || !prod.ativo) return i.reply({ content: '❌ Produto não encontrado ou inativo.', ephemeral: true });
      if (prod.estoque !== -1 && prod.estoque < qty) {
        return i.reply({ content: `❌ Estoque insuficiente. Disponível: ${prod.estoque}`, ephemeral: true });
      }
      const carrinho = DB.carrinhos.get(userId) || [];
      const idx = carrinho.findIndex(x => x.id === id);
      if (idx >= 0) carrinho[idx].quantidade += qty;
      else carrinho.push({ id, nome: prod.nome, preco: prod.preco, quantidade: qty });
      DB.carrinhos.set(userId, carrinho);
      return i.reply({ content: `✅ **${prod.nome}** (x${qty}) adicionado ao carrinho!`, ephemeral: true });
    }

    if (sub === 'ver') {
      const embed = embedCarrinho(userId);
      const carrinho = DB.carrinhos.get(userId) || [];
      const row = carrinho.length ? new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('checkout').setLabel('Finalizar Compra').setEmoji('💳').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('limpar_carrinho').setLabel('Limpar').setEmoji('🗑️').setStyle(ButtonStyle.Danger)
      ) : null;
      return i.reply({ embeds: [embed], components: row ? [row] : [], ephemeral: true });
    }

    if (sub === 'remover') {
      const id = i.options.getString('id');
      const carrinho = (DB.carrinhos.get(userId) || []).filter(x => x.id !== id);
      DB.carrinhos.set(userId, carrinho);
      return i.reply({ content: '🗑️ Item removido do carrinho.', ephemeral: true });
    }

    if (sub === 'limpar') {
      DB.carrinhos.set(userId, []);
      return i.reply({ content: '🗑️ Carrinho limpo!', ephemeral: true });
    }
  }

  // /comprar
  if (cmd === 'comprar') {
    const userId = i.user.id;
    const metodo = i.options.getString('metodo');
    const carrinho = DB.carrinhos.get(userId) || [];
    if (!carrinho.length) return i.reply({ content: '🛒 Seu carrinho está vazio!', ephemeral: true });

    let total = carrinho.reduce((s, item) => s + item.preco * item.quantidade, 0);
    const pedidoId = gerarId('pedido');
    const pedido = {
      id: pedidoId, userId, usuario: i.user.tag,
      itens: [...carrinho], total, metodo,
      status: 'aguardando_pagamento',
      criadoEm: new Date(), entregueEm: null,
      conteudo: null
    };
    DB.pedidos.set(pedidoId, pedido);
    DB.carrinhos.set(userId, []);

    // Remover do estoque
    carrinho.forEach(item => {
      const prod = DB.produtos.get(item.id);
      if (prod && prod.estoque !== -1) {
        prod.estoque = Math.max(0, prod.estoque - item.quantidade);
        prod.vendas = (prod.vendas || 0) + item.quantidade;
        DB.produtos.set(item.id, prod);
      }
    });

    const metodosInfo = {
      pix: { emoji: '💰', info: 'Chave PIX: **pagamentos@stormbot.com**\nApós pagar, envie o comprovante.' },
      cartao: { emoji: '💳', info: 'Clique no botão abaixo para acessar o checkout seguro.' },
      cripto: { emoji: '🪙', info: 'Carteira BTC: **1A2b3C4d...**\nEnvie o hash da transação.' },
      cupom: { emoji: '🎁', info: 'Informe o código do cupom ao suporte.' }
    };
    const mi = metodosInfo[metodo] || { emoji: '💳', info: 'Entre em contato com o suporte.' };

    const embed = embedBase(`📋 Pedido Criado: ${pedidoId}`, '#FFD700')
      .addFields(
        { name: '📦 Itens', value: carrinho.map(x => `${x.nome} x${x.quantidade}`).join('\n') },
        { name: '💰 Total', value: fmt(total), inline: true },
        { name: `${mi.emoji} Pagamento`, value: mi.info }
      )
      .setDescription('✅ Pedido registrado com sucesso!\nAguardando confirmação de pagamento.');

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`status_pedido_${pedidoId}`).setLabel('Ver Status').setEmoji('📋').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`suporte_${pedidoId}`).setLabel('Suporte').setEmoji('💬').setStyle(ButtonStyle.Secondary)
    );

    await i.reply({ embeds: [embed], components: [row], ephemeral: true });

    // Log para admins
    if (DB.config.logChannel) {
      const guild = i.guild;
      const logCh = guild.channels.cache.get(DB.config.logChannel);
      if (logCh) {
        const logEmbed = embedBase(`🆕 Novo Pedido: ${pedidoId}`, '#00FF7F')
          .addFields(
            { name: '👤 Cliente', value: `${i.user.tag} (<@${i.user.id}>)`, inline: true },
            { name: '💰 Valor', value: fmt(total), inline: true },
            { name: '💳 Método', value: metodo, inline: true },
            { name: '📦 Itens', value: carrinho.map(x => `${x.nome} x${x.quantidade}`).join(', ') }
          );
        await logCh.send({ embeds: [logEmbed] }).catch(() => {});
      }
    }
  }

  // /pedido
  if (cmd === 'pedido') {
    if (sub === 'status') {
      const id = i.options.getString('id');
      const pedido = DB.pedidos.get(id);
      if (!pedido) return i.reply({ content: `❌ Pedido \`${id}\` não encontrado.`, ephemeral: true });
      if (pedido.userId !== i.user.id && !isAdmin(i.member)) {
        return i.reply({ content: '❌ Sem permissão.', ephemeral: true });
      }

      const statusEmoji = {
        aguardando_pagamento: '⏳',
        pago: '✅',
        processando: '🔄',
        entregue: '📦',
        cancelado: '❌'
      };
      const embed = embedBase(`📋 Pedido ${pedido.id}`)
        .addFields(
          { name: 'Status', value: `${statusEmoji[pedido.status] || '❓'} ${pedido.status.replace(/_/g, ' ').toUpperCase()}` },
          { name: '💰 Total', value: fmt(pedido.total), inline: true },
          { name: '💳 Método', value: pedido.metodo, inline: true },
          { name: '📅 Data', value: pedido.criadoEm.toLocaleString('pt-BR'), inline: true },
          { name: '📦 Itens', value: pedido.itens.map(x => `${x.nome} x${x.quantidade}`).join('\n') }
        );
      if (pedido.status === 'entregue' && pedido.conteudo) {
        embed.addFields({ name: '📨 Entrega', value: `\`\`\`${pedido.conteudo}\`\`\`` });
      }
      return i.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'listar') {
      const meusPedidos = [...DB.pedidos.values()].filter(p => p.userId === i.user.id);
      if (!meusPedidos.length) return i.reply({ content: '📭 Você ainda não tem pedidos.', ephemeral: true });
      const desc = meusPedidos.slice(0, 10).map(p =>
        `**\`${p.id}\`** • ${fmt(p.total)} • ${p.status}`
      ).join('\n');
      const embed = embedBase(`📋 Meus Pedidos (${meusPedidos.length})`).setDescription(desc);
      return i.reply({ embeds: [embed], ephemeral: true });
    }

    if (sub === 'entregar') {
      if (!isAdmin(i.member)) return i.reply({ content: '❌ Sem permissão.', ephemeral: true });
      const id = i.options.getString('id');
      const conteudo = i.options.getString('conteudo');
      const pedido = DB.pedidos.get(id);
      if (!pedido) return i.reply({ content: `❌ Pedido \`${id}\` não encontrado.`, ephemeral: true });

      pedido.status = 'entregue';
      pedido.entregueEm = new Date();
      pedido.conteudo = conteudo || null;
      DB.pedidos.set(id, pedido);

      // DM para o cliente
      const cliente = await i.guild.members.fetch(pedido.userId).catch(() => null);
      if (cliente) {
        const dmEmbed = embedBase(`📦 Pedido Entregue: ${pedido.id}`, '#00FF7F')
          .setDescription('Seu pedido foi entregue! Obrigado pela compra! 🎉')
          .addFields({ name: '⭐ Avaliação', value: `Use \`/avaliacao pedido:${pedido.id}\` para avaliar.` });
        if (conteudo) dmEmbed.addFields({ name: '📨 Seu Produto', value: `\`\`\`${conteudo}\`\`\`` });
        await cliente.send({ embeds: [dmEmbed] }).catch(() => {});
      }
      return i.reply({ content: `✅ Pedido **${id}** marcado como entregue.`, ephemeral: true });
    }

    if (sub === 'cancelar') {
      if (!isAdmin(i.member)) return i.reply({ content: '❌ Sem permissão.', ephemeral: true });
      const id = i.options.getString('id');
      const motivo = i.options.getString('motivo') || 'Sem motivo especificado.';
      const pedido = DB.pedidos.get(id);
      if (!pedido) return i.reply({ content: `❌ Pedido \`${id}\` não encontrado.`, ephemeral: true });
      pedido.status = 'cancelado';
      pedido.motivoCancelamento = motivo;
      DB.pedidos.set(id, pedido);

      const cliente = await i.guild.members.fetch(pedido.userId).catch(() => null);
      if (cliente) {
        const dmEmbed = embedBase(`❌ Pedido Cancelado: ${pedido.id}`, '#FF6B6B')
          .addFields({ name: '📝 Motivo', value: motivo });
        await cliente.send({ embeds: [dmEmbed] }).catch(() => {});
      }
      return i.reply({ content: `✅ Pedido **${id}** cancelado.`, ephemeral: true });
    }
  }

  // /avaliacao
  if (cmd === 'avaliacao') {
    const pedidoId = i.options.getString('pedido');
    const nota = i.options.getInteger('nota');
    const comentario = i.options.getString('comentario') || '';
    const pedido = DB.pedidos.get(pedidoId);
    if (!pedido) return i.reply({ content: '❌ Pedido não encontrado.', ephemeral: true });
    if (pedido.userId !== i.user.id) return i.reply({ content: '❌ Este não é seu pedido.', ephemeral: true });
    if (pedido.status !== 'entregue') return i.reply({ content: '❌ O pedido ainda não foi entregue.', ephemeral: true });
    if (DB.avaliacoes.find(a => a.pedidoId === pedidoId)) {
      return i.reply({ content: '❌ Você já avaliou este pedido.', ephemeral: true });
    }

    DB.avaliacoes.push({ pedidoId, userId: i.user.id, usuario: i.user.tag, nota, comentario, data: new Date() });
    const estrelas = '⭐'.repeat(nota) + '☆'.repeat(5 - nota);
    return i.reply({ content: `✅ Avaliação registrada!\n${estrelas}\n> ${comentario || '*Sem comentário*'}`, ephemeral: true });
  }

  // /avaliacoes
  if (cmd === 'avaliacoes') {
    if (!DB.avaliacoes.length) return i.reply({ content: '📭 Nenhuma avaliação ainda.', ephemeral: true });
    const media = DB.avaliacoes.reduce((s, a) => s + a.nota, 0) / DB.avaliacoes.length;
    const desc = DB.avaliacoes.slice(-10).reverse().map(a =>
      `${'⭐'.repeat(a.nota)} — **${a.usuario}**\n> ${a.comentario || '*Sem comentário*'}`
    ).join('\n\n');
    const embed = embedBase(`⭐ Avaliações da Loja`)
      .setDescription(desc)
      .addFields(
        { name: '📊 Média', value: `${media.toFixed(1)} ⭐`, inline: true },
        { name: '📝 Total', value: String(DB.avaliacoes.length), inline: true }
      );
    return i.reply({ embeds: [embed] });
  }

  // /painel
  if (cmd === 'painel') {
    if (!isAdmin(i.member)) return i.reply({ content: '❌ Sem permissão.', ephemeral: true });
    const totalVendas = [...DB.pedidos.values()].filter(p => p.status !== 'cancelado').reduce((s, p) => s + p.total, 0);
    const pedidosHoje = [...DB.pedidos.values()].filter(p => {
      const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
      return p.criadoEm >= hoje;
    }).length;

    const embed = embedBase(`⚙️ Painel Administrativo — ${DB.config.nomeLoja}`, '#FF6B6B')
      .addFields(
        { name: '💰 Total Faturado', value: fmt(totalVendas), inline: true },
        { name: '📦 Produtos', value: String(DB.produtos.size), inline: true },
        { name: '📋 Pedidos', value: String(DB.pedidos.size), inline: true },
        { name: '🆕 Pedidos Hoje', value: String(pedidosHoje), inline: true },
        { name: '⭐ Avaliações', value: String(DB.avaliacoes.length), inline: true },
        { name: '👥 Carrinhos Ativos', value: String([...DB.carrinhos.values()].filter(c => c.length).length), inline: true }
      );

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('painel_pedidos_pendentes').setLabel('Pedidos Pendentes').setEmoji('⏳').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('painel_estoque_baixo').setLabel('Estoque Baixo').setEmoji('⚠️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('painel_relatorio').setLabel('Relatório').setEmoji('📊').setStyle(ButtonStyle.Secondary)
    );

    return i.reply({ embeds: [embed], components: [row], ephemeral: true });
  }

  // /config
  if (cmd === 'config') {
    if (!isAdmin(i.member)) return i.reply({ content: '❌ Sem permissão.', ephemeral: true });

    if (sub === 'loja') {
      DB.config.nomeLoja = i.options.getString('nome');
      return i.reply({ content: `✅ Nome da loja atualizado para **${DB.config.nomeLoja}**`, ephemeral: true });
    }
    if (sub === 'cor') {
      DB.config.corEmbed = i.options.getString('hex');
      return i.reply({ content: `✅ Cor dos embeds: **${DB.config.corEmbed}**`, ephemeral: true });
    }
    if (sub === 'adminrole') {
      DB.config.adminRole = i.options.getRole('cargo').id;
      return i.reply({ content: `✅ Cargo admin definido!`, ephemeral: true });
    }
    if (sub === 'logchannel') {
      DB.config.logChannel = i.options.getChannel('canal').id;
      return i.reply({ content: `✅ Canal de logs definido!`, ephemeral: true });
    }
    if (sub === 'ver') {
      const embed = embedBase('⚙️ Configurações Atuais')
        .addFields(
          { name: '🏪 Nome', value: DB.config.nomeLoja, inline: true },
          { name: '🎨 Cor', value: DB.config.corEmbed, inline: true },
          { name: '👮 Admin Role', value: DB.config.adminRole ? `<@&${DB.config.adminRole}>` : 'Não definido', inline: true },
          { name: '📋 Log Channel', value: DB.config.logChannel ? `<#${DB.config.logChannel}>` : 'Não definido', inline: true }
        );
      return i.reply({ embeds: [embed], ephemeral: true });
    }
  }
}

// ─── Handlers de Botões ────────────────────────────────────────────────────
async function handleButton(i) {
  const id = i.customId;

  if (id === 'ver_produtos') {
    const prods = [...DB.produtos.values()].filter(p => p.ativo);
    if (!prods.length) return i.reply({ content: '📭 Nenhum produto disponível.', ephemeral: true });
    const select = new StringSelectMenuBuilder().setCustomId('selecionar_produto')
      .setPlaceholder('Escolha um produto...')
      .addOptions(prods.slice(0, 25).map(p => ({
        label: p.nome.substring(0, 25), value: p.id,
        description: `${fmt(p.preco)} | ${p.categoria}`, emoji: '🏷️'
      })));
    return i.reply({ components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
  }

  if (id === 'ver_carrinho') return i.reply({ embeds: [embedCarrinho(i.user.id)], ephemeral: true });

  if (id === 'ver_pedidos') {
    const meus = [...DB.pedidos.values()].filter(p => p.userId === i.user.id);
    const desc = meus.length
      ? meus.slice(-5).reverse().map(p => `\`${p.id}\` • ${fmt(p.total)} • ${p.status}`).join('\n')
      : 'Nenhum pedido ainda.';
    return i.reply({ embeds: [embedBase('📋 Meus Pedidos').setDescription(desc)], ephemeral: true });
  }

  if (id === 'ver_avaliacoes') {
    const embed = DB.avaliacoes.length
      ? embedBase('⭐ Avaliações').setDescription(
          DB.avaliacoes.slice(-5).reverse().map(a => `${'⭐'.repeat(a.nota)} **${a.usuario}**: ${a.comentario || '*—*'}`).join('\n')
        )
      : embedBase('⭐ Avaliações').setDescription('Nenhuma avaliação ainda.');
    return i.reply({ embeds: [embed], ephemeral: true });
  }

  if (id === 'checkout') {
    const carrinho = DB.carrinhos.get(i.user.id) || [];
    if (!carrinho.length) return i.reply({ content: '🛒 Carrinho vazio!', ephemeral: true });
    const select = new StringSelectMenuBuilder().setCustomId('selecionar_pagamento')
      .setPlaceholder('Método de pagamento...')
      .addOptions([
        { label: 'PIX', value: 'pix', emoji: '💰' },
        { label: 'Cartão', value: 'cartao', emoji: '💳' },
        { label: 'Cripto', value: 'cripto', emoji: '🪙' },
        { label: 'Cupom', value: 'cupom', emoji: '🎁' }
      ]);
    return i.reply({ content: '💳 Escolha o método de pagamento:', components: [new ActionRowBuilder().addComponents(select)], ephemeral: true });
  }

  if (id === 'limpar_carrinho') {
    DB.carrinhos.set(i.user.id, []);
    return i.reply({ content: '🗑️ Carrinho limpo!', ephemeral: true });
  }

  if (id.startsWith('add_carrinho_')) {
    const prodId = id.replace('add_carrinho_', '');
    const prod = DB.produtos.get(prodId);
    if (!prod) return i.reply({ content: '❌ Produto não encontrado.', ephemeral: true });
    const carrinho = DB.carrinhos.get(i.user.id) || [];
    const idx = carrinho.findIndex(x => x.id === prodId);
    if (idx >= 0) carrinho[idx].quantidade++;
    else carrinho.push({ id: prodId, nome: prod.nome, preco: prod.preco, quantidade: 1 });
    DB.carrinhos.set(i.user.id, carrinho);
    return i.reply({ content: `✅ **${prod.nome}** adicionado ao carrinho!`, ephemeral: true });
  }

  if (id.startsWith('status_pedido_')) {
    const pedidoId = id.replace('status_pedido_', '');
    const pedido = DB.pedidos.get(pedidoId);
    if (!pedido) return i.reply({ content: '❌ Pedido não encontrado.', ephemeral: true });
    return i.reply({ content: `📋 Pedido **${pedidoId}**: Status → **${pedido.status}**`, ephemeral: true });
  }

  if (id.startsWith('suporte_')) {
    return i.reply({ content: '💬 Entre em contato com nosso suporte! Mencione um <@&ADMIN_ROLE_ID> ou abra um ticket.', ephemeral: true });
  }

  if (id === 'painel_pedidos_pendentes') {
    const pendentes = [...DB.pedidos.values()].filter(p => p.status === 'aguardando_pagamento');
    const desc = pendentes.length
      ? pendentes.map(p => `\`${p.id}\` • ${p.usuario} • ${fmt(p.total)}`).join('\n')
      : 'Nenhum pedido pendente.';
    return i.reply({ embeds: [embedBase('⏳ Pedidos Pendentes').setDescription(desc)], ephemeral: true });
  }

  if (id === 'painel_estoque_baixo') {
    const baixo = [...DB.produtos.values()].filter(p => p.estoque !== -1 && p.estoque <= 5);
    const desc = baixo.length
      ? baixo.map(p => `\`${p.id}\` **${p.nome}** — ${p.estoque} unidades`).join('\n')
      : '✅ Nenhum produto com estoque baixo.';
    return i.reply({ embeds: [embedBase('⚠️ Estoque Baixo', '#FF6B6B').setDescription(desc)], ephemeral: true });
  }

  if (id === 'painel_relatorio') {
    const total = [...DB.pedidos.values()].reduce((s, p) => p.status !== 'cancelado' ? s + p.total : s, 0);
    const entregues = [...DB.pedidos.values()].filter(p => p.status === 'entregue').length;
    const cancelados = [...DB.pedidos.values()].filter(p => p.status === 'cancelado').length;
    const embed = embedBase('📊 Relatório Geral')
      .addFields(
        { name: '💰 Faturamento Total', value: fmt(total), inline: true },
        { name: '✅ Entregas', value: String(entregues), inline: true },
        { name: '❌ Cancelados', value: String(cancelados), inline: true },
        { name: '📦 Produtos Ativos', value: String([...DB.produtos.values()].filter(p => p.ativo).length), inline: true }
      );
    return i.reply({ embeds: [embed], ephemeral: true });
  }
}

// ─── Handlers de Select Menu ───────────────────────────────────────────────
async function handleSelect(i) {
  if (i.customId === 'selecionar_produto') {
    const id = i.values[0];
    const prod = DB.produtos.get(id);
    if (!prod) return i.reply({ content: '❌ Produto não encontrado.', ephemeral: true });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`add_carrinho_${id}`).setLabel('Adicionar ao Carrinho').setEmoji('🛒').setStyle(ButtonStyle.Primary)
    );
    return i.reply({ embeds: [embedProduto(prod)], components: [row], ephemeral: true });
  }

  if (i.customId === 'selecionar_pagamento') {
    const metodo = i.values[0];
    const userId = i.user.id;
    const carrinho = DB.carrinhos.get(userId) || [];
    if (!carrinho.length) return i.reply({ content: '🛒 Carrinho vazio!', ephemeral: true });

    const total = carrinho.reduce((s, x) => s + x.preco * x.quantidade, 0);
    const pedidoId = gerarId('pedido');
    DB.pedidos.set(pedidoId, {
      id: pedidoId, userId, usuario: i.user.tag,
      itens: [...carrinho], total, metodo,
      status: 'aguardando_pagamento',
      criadoEm: new Date(), conteudo: null
    });
    DB.carrinhos.set(userId, []);

    const embed = embedBase(`✅ Pedido ${pedidoId} Criado!`, '#00FF7F')
      .addFields(
        { name: '💰 Total', value: fmt(total), inline: true },
        { name: '💳 Pagamento', value: metodo, inline: true }
      );
    return i.reply({ embeds: [embed], ephemeral: true });
  }
}

// ─── Handlers de Modal ─────────────────────────────────────────────────────
async function handleModal(i) {
  // Espaço para modais futuros (ex: cupom, feedback personalizado)
}

// ─── Registro de Comandos & Start ──────────────────────────────────────────
client.once('ready', async () => {
  console.log(`\n✅ ${client.user.tag} online!`);
  console.log(`📦 Registrando ${commands.length} slash commands...`);

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(client.user.id, process.env.GUILD_ID), { body: commands });
    console.log('✅ Slash commands registrados com sucesso!');
  } catch (err) {
    console.error('❌ Erro ao registrar comandos:', err);
  }

  client.user.setPresence({
    activities: [{ name: `${DB.config.nomeLoja} | /loja`, type: 2 }],
    status: 'online'
  });

  console.log(`\n🏪 ${DB.config.nomeLoja} — Bot de Vendas pronto!`);
  console.log('─'.repeat(50));
});

client.login(process.env.DISCORD_TOKEN);
