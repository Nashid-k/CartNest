const User = require('../models/userModel'); 
const Wallet = require('../models/walletModel'); 

const renderWallet = async (req, res) => {
    try {
        
        if (!req.session.userId) {
            req.flash("error", "Please log in to view your wallet");
            return res.redirect("/login");
        }

        const userId = req.session.userId;
        


        const user = await User.findById(userId);
        if (!user) {
            console.error(`User not found for id: ${userId}`);
            req.flash("error", "User account not found. Please log in again.");
            return res.redirect("/login");
        }

       
        const wallet = await Wallet.findOne({ userId: userId });
        if (!wallet) {
            console.error(`Wallet not found for user: ${userId}`);
            req.flash("error", "Wallet not found. Please try again later.");
            return res.redirect("/");
        }

    
        wallet.transactions.sort((a, b) => new Date(b.date) - new Date(a.date));

  
        res.render("wallet", {
            title: "Your Wallet",
            balance: wallet.balance,
            transactions: wallet.transactions,
            userData:user
            
        });
    } catch (error) {
        console.error("Error in renderWallet:", error);
        req.flash("error", "An unexpected error occurred. Please try again.");
        res.redirect("/");
    }
};


const addMoneyToWallet = async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: "Unauthorized" });
    return res.status(410).json({ error: "Wallet funding is unavailable until it is connected to a verified payment flow." });
};

module.exports = {
    renderWallet,
    addMoneyToWallet,
};
