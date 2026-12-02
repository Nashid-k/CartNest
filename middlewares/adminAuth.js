const User = require('../models/userModel')
const is_login = async(req,res,next)=>{
    try{
        if (!req.session.adminId) return res.redirect('/admin')
        const admin = await User.findById(req.session.adminId).select('_id is_admin block')
        if (!admin || !admin.is_admin || admin.block) {
            delete req.session.adminId
            delete req.session.isAdmin
            return res.redirect('/admin')
        }
        next()
    } catch(error){
        console.error('Admin authorization failed:', error.message)
        res.status(500).send('Internal server error')
    }
}

const is_logout = async(req,res,next)=>{
    try{
       if(req.session.adminId){
        res.redirect('/admin')
       }else{
        next()
       }
    }catch(error){
        console.log(error.message);
    }
}

module.exports = {is_login,
    is_logout}
