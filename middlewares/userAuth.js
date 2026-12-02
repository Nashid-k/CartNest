const User = require('../models/userModel');

const is_login = async (req, res, next) => {
    try {
        if (!req.session.userId) return res.redirect('/login');
        const user = await User.findById(req.session.userId).select('_id block')
        if (!user || user.block) {
            return req.session.destroy(() => res.redirect('/login'))
        }
        next();
    } catch (error) {
        console.log(error.message);
        res.status(500).send({ message: "Internal server error" });
    }
};

const is_logout = async (req, res, next) => {
    try {
        if (req.session.userId) {
            res.redirect('/');
        } else {
            next();
        }
    } catch (error) {
        console.log(error.message);
        res.status(500).send({ message: "Internal server error" });
    }
};



module.exports = {
    is_login,
    is_logout,

};
