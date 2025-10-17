require('dotenv').config();
const { Client, LocalAuth } = require('whatsapp-web.js');
const mongoose = require('mongoose');
const qrcode = require('qrcode-terminal');
const cron = require('node-cron');

const uri = "mongodb+srv://datajambu:dJ34iaBZ@cluster0.wkxzrm9.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0";
const DATABASE_NAME = 'datajambu'

async function connectDB() {
    console.log('Conectando ao MongoDB Atlas...');
    try {
        await mongoose.connect(uri, {
            dbName: DATABASE_NAME,
            serverSelectionTimeoutMS: 5000
        });
        console.log('Conexão com o MongoDB estabelecida com sucesso!');
    } catch (error) {
        console.error('ERRO Fakha em conectar ao MongoDB Atlas:', error);
        process.exit(1);
    }
}

const birthdaySchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true },
    day: { type: Number, required: true, min: 1, max: 31 },
    month: { type: Number, required: true, min: 1, max: 12 },
    groupId: { type: String, required: true }
});

birthdaySchema.index({ name: 1, groupId: 1 }, { unique: true });

const Birthday = mongoose.model('Birthday', birthdaySchema);

const client = new Client({
    authStrategy: new LocalAuth({ clientId: "datajambu" }),
    puppeteer: {
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-gpu',
            '--disable-dev-shm-usage',
        ],
    },
    webVersionCache: {
        type: 'remote',
        remotePath: 'https://raw.githubusercontent.com/wwebjs/public/master/html/2.2413.47.html',
    }
});

client.on('qr', (qr) => {
    console.log('QR Code Recebido. Escaneie este QR Code no seu celular:', qr);
    
});

client.on('ready', () => {
    console.log('Cliente está pronto! O Datajambu está conectado ao Whatsapp.');
    // CRON JOB: Agenda para rodar 'happyBday' todo dia às 8h da manhã
    cron.schedule('0 8 * * *', () => {
        happyBday(client);
    }, {
        scheduled: true,
        timezone: "America/Sao_Paulo"
    });
    // CRON JOB: Agenda para rodar 'bdaysThisWeek' toda Segunda às 9h da manhã
    cron.schedule('30 7 * * 1', () => {
        bdaysThisWeek(client);
    }, {
        scheduled: true,
        timezone: "America/Sao_Paulo"
    });
    console.log('Todas as tarefas de verificação de aniversários agendadas com sucesso.');
});

client.on('message', async (message) => {
    const groupId = message.from;
    const args = message.body.split(' ');
    const command = args[0].toLowerCase();

    // Comando !add [Nome][DD/MM]
    if (command === '!add') {
        // Verifica se há pelo menos 2 argumentos (nome e data)
        if (args.length < 2) {
            message.reply('Formato incorreto! Use `!add [Nome] [DD/MM]`');
            return;
        }

        const datePart = args[args.length - 1];
        const name = args.slice(1, args.length - 1).join(' ');

        // Validação de nome vazio
        if (!name || name.trim().length === 0) {
            // Ex: !add 01/01
            if (datePart.match(/^\d{2}\/\d{2}$/)) {
                message.reply('Faltou o nome! Use: `!add [Nome] [DD/MM]`');
                return;
            }
            // Ex: !add [espaços em branco] 01/01
            message.reply('O nome não pode ser vazio. Use: `!add [Nome] [DD/MM]`');
            return;
        }

        const dateParts = datePart.split('/');
        const day = parseInt(dateParts[0]);
        const month = parseInt(dateParts[1]);

        if (isNaN(day) || isNaN(month) || !isRealDate(day, month)) {
            message.reply('Data inválida! Use `!add [Nome] [DD/MM]`');
            return;
        }

        try {
            const newBirthday = new Birthday({
                name: name.toLowerCase(),
                day,
                month,
                groupId
            });
            await newBirthday.save();
            message.reply(`✨ Agora sei o aniversário de *${capitalizeName(name)}*!`);
        } catch (error) {
            if (error.code === 11000) {
                message.reply(`*${capitalizeName(name)}* já tem um aniversário salvo neste grupo.`);
            } else {
                console.log('Erro ao adicionar aniversário:', error);
                message.reply('Não tô conseguindo salvar seu aniversário. Tente novamente depois.')
            }
        }
    }

    // Comando !remove [Nome]
    if (command === '!remove') {
        if (!groupId) {
            message.reply('Esse comando só pode ser usado em grupos.');
            return;
        }
        if (args.length < 2) {
            message.reply('Formato incorreto! Use `!remove [Nome]`');
            return;
        }

        const nameToRemove = args.slice(1).join(' ').toLowerCase();

        try {
            const result = await Birthday.deleteOne({ name: nameToRemove, groupId });
            if (result.deletedCount > 0) {
                message.reply(`🪦 Esqueci quando *${capitalizeName(nameToRemove)}* nasceu...`);
            } else {
                message.reply(`🤖 Eu nem sabia que *${capitalizeName(nameToRemove)}* tinha nascido!`);
            }
        } catch (error) {
            console.error('Erro ao remover aniversário:', error)
            message.reply('Não consegui remover o aniversário. Tente novamente depois.');
        }
    }

    // Comando !lista
    if (command === '!lista') {
        try {
            const allBirthdays = await Birthday.find({ groupId }).sort({ month: 1, day: 1 });
            if (allBirthdays.length === 0) {
                return message.reply('Ainda não sei nenhum aniversário neste grupo.');
            }

            let replyMessage = '🦜 *Aniversários dos Xiolers:*\n\n';
            allBirthdays.forEach(bday => {
                const displayName = capitalizeName(bday.name);
                const dayFormatted = String(bday.day).padStart(2, '0');
                const monthFormatted = String(bday.month).padStart(2, '0');
                replyMessage += `${dayFormatted}/${monthFormatted} - ${displayName}\n`;
            });
            message.reply(replyMessage);
        } catch (error) {
            console.error('Erro ao listar aniversários:', error);
            message.reply('Não consegui lembrar dos aniversários no momento. Tente novamente depois.');
        }
    }

    // Comando !proximos
    if (command === '!proximos') {
        try {
            let allBirthdays = await Birthday.find({ groupId }).lean();

            if (allBirthdays.length === 0) {
                return message.reply('Nenhum aniversário a vista...');
            }

            allBirthdays.forEach(bday => {
                bday.sortValue = bdayPriority(bday.day, bday.month);
            });

            allBirthdays.sort((a, b) => a.sortValue - b.sortValue);

            const upcomingBirthdays = allBirthdays.slice(0, 3);
            let replyMessage = '🎉 *Próximos aniversários:*\n\n';
            upcomingBirthdays.forEach((bday) => {
                const displayName = capitalizeName(bday.name);
                const dayFormatted = String(bday.day).padStart(2, '0');
                const monthFormatted = String(bday.month).padStart(2, '0');
                const nextYearMarker = bday.sortValue > 10000 ? ' (Ano que vem)' : '';
                replyMessage += `${dayFormatted}/${monthFormatted} - *${displayName}*${nextYearMarker}\n`;
            });
            message.reply(replyMessage);
        } catch (error) {
            console.error('Erro ao listar próximos aniversários:', error);
            message.reply('Não consegui calcular os próximos aniversários. Tente novamente depois.');
        }
    }

    // Comando !help
    if (command === '!help') {
        const helpMessage = `🤖 Oi, eu sou o DataJambu e guardo o aniversário dos membros do grupo! 🤖\n\n` +
                `*Como me usar:*\n\n` +
                `✏️ *!add [Nome] [DD/MM]*\n` +
                `Adiciona um aniversário (ex. \`!add Henrique Jambu 09/06\`)\n\n` +
                `❌ *!remove [Nome]*\n` +
                `Remove um aniversário da minha cabeça.\n\n` +
                `📋 *!lista*\n` +
                `Lista todos os aniversários que eu sei neste grupo.\n\n` +
                `3️⃣ *!proximos*\n` +
                `Mostra os 3 próximos aniversários neste grupo.\n\n` +
                `🆘 *!help*\n` +
                `Mostra essa mensagem de ajuda. Gostou? :)`;
            message.reply(helpMessage);
    }
});

// Funções
function isRealDate(day, month) {
    if (day < 1 || month < 1 || month > 12) {
        return false;
    }
    const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (month === 2) {
        return day <= daysInMonth[month - 1];
    }
    return day <= daysInMonth[month - 1];
}

function getStartOfTheWeek() {
    const today = new Date();
    // 0 = Domingo ... 6 = Sábado
    const dayOfWeek = today.getDay();
    // Se a função rodar na Segunda (1), 'start' é hoje
    let start = new Date(today);
    const end = new Date(start);
    // Calcula quantos dias voltar/avançar para chegar na Segunda
    let daysToMonday = 0;
    if (dayOfWeek !== 1) {
        daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
        start.setDate(today.getDate() - daysToMonday);
    }
    // Define o horário de inicio
    start.setHours(0, 0, 0, 0);
    // Calcula o fim da semana (6 dias após a Segunda)
    end.setDate(start.getDate() + 6);
    // Define o horário de fim
    end.setHours(23, 59, 59, 999);

    return { today: today, start: start, end: end };
}

function capitalizeName(name) {
    return name.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function bdayPriority(day, month) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const currentDay = now.getDate();
    // Cria a data do aniversário neste ano às 9h da manhã
    const bdayThisYear = new Date(currentYear, month - 1, day, 9, 0, 0);
    // Verifica se a data já passou (incluindo hoje APÓS AS 9H)
    if (bdayThisYear.getTime() < now.getTime()) {
        //  Se já passou, força a data para o final da lista (próximo ano)
        return 10000 + (month * 100) + day
    } else {
        // Se não passou, mantém a data no início da lista
        return (month * 100) + day;
    }
}

const groupByGroup = (birthdays) => {
    return birthdays.reduce((accumulator, birthday) => {
        const groupKey = birthday.groupId;
        if (!accumulator[groupKey]) {
            accumulator[groupKey] = [];
        }
        accumulator[groupKey].push(birthday);
        return accumulator;
    }, {});
}

async function happyBday(client) {
    if (!mongoose.connection.readyState) {
        console.log('Tentativa de envio falhou: MongoDB Atlas não conectado.');
        return;
    }
    // Obtém a data de hoje
    const today = new Date();
    const currentDay = today.getDate();
    const currentMonth = today.getMonth() + 1;
    console.log(`Verificação diária iniciada para ${currentDay}/${currentMonth}`);
    try {
        // Busca todos os aniversariantes do dia
        const bdayPeople = await Birthday.find({
            day: currentDay,
            month: currentMonth
        }).exec();

        if (bdayPeople.length === 0) {
            console.log('Nenhuma aniversário hoje.');
            return;
        }
        // Agrupa os aniversariantes por grupo
        const bdaysByGroup = groupByGroup(bdayPeople);
        // Formata e envia a mensagem para cada grupo
        for (const groupId in bdaysByGroup) {
            const bdayList = bdaysByGroup[groupId];
            let peopleList = bdayList.map(bday => capitalizeName(bday.name)).join(' e ');
            let replyMessage = `🚨 Atenção xiolas! 🚨\n\nHoje é aniversário de ${peopleList}! Parabéns!! Que o dia de hoje seja cheio de felicidade e de muito jambu! 🎂🥳`;
        await client.sendMessage(groupId, replyMessage);
        console.log(`Mensagem de parabéns enviada para o grupo ${groupId} (${bdayPeople.length} aniversariante(s))`)
        }
    } catch (error) {
    console.log('ERRO na Tarefa Diária de Aniversários:', error);
    }
}

async function bdaysThisWeek(client) {
    if (!mongoose.connection.readyState) {
        console.log('Tentativa de aviso semanal falhou. MongoDB não conectado.');
        return;
    }

    const {start, end} = getStartOfTheWeek();
    console.log(`Aviso semanal iniciado. Verificando aniversários de ${start.toLocaleDateString()} a ${end.toLocaleDateString()}`);

    try {
        // Busca todos os aniversários no banco de dados
        const allBirthdays = await Birthday.find({}).exec();
        // Filtra os que caem na semana
        const bdaysOfTheWeek = allBirthdays.filter(bday => {
            // Cria um objeto Date para o aniversário este ano
            const bdayDate = new Date(start.getFullYear(), bday.month - 1, bday.day);
            // Corrige para o próximo ano se o aniversário já passou
            if (bdayDate < start && bdayDate.getMonth() < start.getMonth()) {
                bdayDate.setFullYear(start.getFullYear() + 1);
            }
            // Verifica se cai entre a Segunda e o Domingo especificados
            return bdayDate >= start && bdayDate < end;
        });

        if (bdaysOfTheWeek.length === 0) {
            console.log('Nenhum aniversário na próxima semana.');
            return;
        }
        // Agrupa os aniversários da semana por grupo
        const bdaysByGroup = groupByGroup(bdaysOfTheWeek);
        // Itera e envia a mensagem para cada grupo
        for (const groupId in bdaysByGroup) {
            const bdaysList = bdaysByGroup[groupId];
            // Ordena por dia
            bdaysList.sort((a, b) => a.day - b.day);
            let replyMessage = `🗓️ *Bom dia xiolas!*\n\n` +
                               `Com uma nova semana chegam novas comemorações! Estes são os aniversariantes da semana:\n\n`;

            bdaysList.forEach(bday => {
                const displayName = capitalizeName(bday.name);
                const dayFormatted = String(bday.day).padStart(2, '0');
                const monthFormatted = String(bday.month).padStart(2, '0');
                replyMessage += `${dayFormatted}/${monthFormatted} - ${displayName}\n`;
            });

            await client.sendMessage(groupId, replyMessage);
            console.log(`Aviso semanal enviado ao grupo ${groupId}`);
        }
    } catch (error) {
        console.log('ERRO na Tarefa Semanal de Aniversários:', error);
    }
}

async function initializeBot() {
    await connectDB(); 
    client.initialize();
}

initializeBot();